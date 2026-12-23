/* Missions page. */
import { WEEKDAYS } from '../core/config.js';
import { cache, ui } from '../core/state.js';
import { $, append, clear, h, shake } from '../core/dom.js';
import {
  addMonths, dateOf, dayTitle, daysBetween, fmtDate, fmtDay, iso, monthBounds, monthLabel, shiftDays, startOfWeek,
  todayStr
} from '../core/dates.js';
import { save } from '../core/storage.js';
import { toast } from '../ui/toast.js';
import { closeSheet, finePointer, openSheet, openSheetEl } from '../ui/sheet.js';
import { empty, field, input, pageHead, seg, stat } from '../ui/components.js';
import { beginView } from '../core/nav.js';
import {
  MISSIONS_SQL, loadMissions, localMissions, mDelete, mInsert, mLoadErr, mPatch, mStore, mUi, missionsChanged,
  moveLocalMissionsUp, uid
} from './pass.js';

/* ══════════════════════════ MISSIONS ══════════════════════════ */
/* Deadlines and things to do, for university, work and life.
   Saved in the Supabase "missions" table. If that table is not there yet,
   they are kept in this browser until it is, then moved up with one tap. */
export const M_AREAS = {
  uni:      ['🎓', 'University', 'var(--c1)'],
  work:     ['💼', 'Work', 'var(--c7)'],
  personal: ['🙋', 'Personal', 'var(--c3)'],
  health:   ['💪', 'Health', 'var(--c5)'],
  money:    ['💰', 'Money', 'var(--c4)'],
  home:     ['🏠', 'Home', 'var(--c2)'],
  other:    ['📌', 'Other', 'var(--muted)'],
};
const M_ALIAS = {
  uni: 'uni', university: 'uni', school: 'uni', phd: 'uni', study: 'uni', class: 'uni', uofg: 'uni', glasgow: 'uni',
  work: 'work', job: 'work', office: 'work', personal: 'personal', me: 'personal', life: 'personal', family: 'personal',
  health: 'health', gym: 'health', sport: 'health', football: 'health', doctor: 'health',
  money: 'money', finance: 'money', bank: 'money', invest: 'money', bills: 'money', home: 'home', house: 'home', dorm: 'home', flat: 'home', other: 'other',
};
const M_REPEAT = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };
const M_STATUS = [['todo', '📋 To do'], ['doing', '⚡ In progress'], ['done', '✅ Done']];
const M_BUCKETS = [['overdue', '⚠️ Overdue'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Later this week'], ['next', 'Next week'], ['later', 'Later'], ['none', 'No date']];
const DAY_NAMES = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
const MONTH_NAMES = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };

/* ── dates ── */
function nextWeekday(from, wd) { const d = dateOf(from); const diff = (wd - d.getDay() + 7) % 7; d.setDate(d.getDate() + diff); return iso(d); }
function addMonthsKeepDay(s, n) {
  const d = dateOf(s), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last)); return iso(d);
}
function nextDue(s, rep) {
  const t = todayStr();
  const step = d => rep === 'daily' ? shiftDays(d, 1) : rep === 'weekly' ? shiftDays(d, 7) : addMonthsKeepDay(d, 1);
  let n = step(s);
  for (let i = 0; i < 400 && n < t; i++) n = step(n);   // an old repeating mission jumps to the next date that is still ahead
  return n;
}
function quickDates() {
  const t = todayStr();
  const sat = nextWeekday(t, 6);
  return [['', 'No date'], [t, 'Today'], [shiftDays(t, 1), 'Tomorrow'], [sat === t ? t : sat, 'Weekend'], [shiftDays(startOfWeek(t), 7), 'Next week']];
}
export function mDayTitle(d) { const t = todayStr(); return d === shiftDays(t, 1) ? 'Tomorrow' : dayTitle(d); }
export function dayPhrase(d) { const t = mDayTitle(d); return ['Today', 'Tomorrow', 'Yesterday'].includes(t) ? t.toLowerCase() : 'on ' + t + (d.slice(0, 4) !== todayStr().slice(0, 4) ? ' ' + d.slice(0, 4) : ''); }
export function fmtTime(t) { return t ? String(t).slice(0, 5) : ''; }

/* ── quick add: "Ethics form fri 5pm #uni !" ── */
export function parseQuick(text) {
  const out = { area: null, priority: null, due_date: null, due_time: null };
  let s = ' ' + text.replace(/\s+/g, ' ') + ' ';
  const t = todayStr();
  const take = (re, fn) => { s = s.replace(re, (...m) => { const r = fn(...m); return r === false ? m[0] : ' '; }); };

  take(/\s#([\p{L}\d]+)(?=\s)/giu, (m, tag) => { const a = M_ALIAS[tag.toLowerCase()]; if (!a) return false; out.area = a; });
  take(/\s!(high|h|urgent|low|l)?(?=\s)/gi, (m, w) => { out.priority = w && /^l/i.test(w) ? 3 : 1; });
  take(/\s!!+(?=\s)/g, () => { out.priority = 1; });

  const pre = '(?:(?:by|on|due|until|till)\\s+)?';
  // times: at 9, 9am, 3:30pm, 14:00
  take(new RegExp('\\s(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm)(?=\\s)', 'gi'), (m, hh, mm, ap) => {
    let H = Number(hh) % 12; if (/pm/i.test(ap)) H += 12; if (H > 23) return false;
    out.due_time = String(H).padStart(2, '0') + ':' + (mm || '00');
  });
  take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/g, (m, hh, mm) => { out.due_time = hh.padStart(2, '0') + ':' + mm; });
  take(/\sat\s+([01]?\d|2[0-3])(?=\s)/gi, (m, hh) => { out.due_time = hh.padStart(2, '0') + ':00'; });

  const setDate = d => { if (!out.due_date) out.due_date = d; };
  take(new RegExp('\\s' + pre + '(today|tonight|tdy)(?=\\s)', 'gi'), () => setDate(t));
  take(new RegExp('\\s' + pre + '(tomorrow|tmr|tmrw|tomoz)(?=\\s)', 'gi'), () => setDate(shiftDays(t, 1)));
  take(new RegExp('\\s' + pre + '(?:the\\s+)?(?:this\\s+)?weekend(?=\\s)', 'gi'), () => setDate(nextWeekday(t, 6)));
  take(new RegExp('\\s' + pre + 'next\\s+week(?=\\s)', 'gi'), () => setDate(shiftDays(startOfWeek(t), 7)));
  take(new RegExp('\\s' + pre + 'next\\s+month(?=\\s)', 'gi'), () => setDate(addMonths(t.slice(0, 7), 1) + '-01'));
  take(new RegExp('\\s' + pre + 'in\\s+(\\d{1,3}|a|one|two|three)\\s+(day|days|week|weeks|month|months)(?=\\s)', 'gi'), (m, n, u) => {
    const k = { a: 1, one: 1, two: 2, three: 3 }[n.toLowerCase()] || Number(n);
    setDate(/^m/i.test(u) ? addMonthsKeepDay(t, k) : shiftDays(t, /^w/i.test(u) ? k * 7 : k));
  });
  take(new RegExp('\\s' + pre + '(next\\s+)?(' + Object.keys(DAY_NAMES).join('|') + ')(?=\\s)', 'gi'), (m, nx, dn) => {
    let d = nextWeekday(t, DAY_NAMES[dn.toLowerCase()]);
    if (nx && startOfWeek(d) === startOfWeek(t)) d = shiftDays(d, 7);
    setDate(d);
  });
  const fixYear = (mo, dd, yy) => {
    let y = yy ? (yy.length === 2 ? 2000 + Number(yy) : Number(yy)) : Number(t.slice(0, 4));
    const mk = () => y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
    if (dd < 1 || dd > 31 || mo < 0 || mo > 11) return false;
    let d = mk();
    if (!yy && daysBetween(d, t) > 60) { y++; d = mk(); }   // a date a few weeks back stays this year, so it shows as late
    if (iso(dateOf(d)) !== d) return false;   // 31 Feb and friends
    setDate(d);
  };
  const months = Object.keys(MONTH_NAMES).join('|');
  take(new RegExp('\\s' + pre + '(\\d{1,2})(?:st|nd|rd|th)?\\s+(' + months + ')(?:\\s+(\\d{4}))?(?=\\s)', 'gi'), (m, dd, mo, yy) => fixYear(MONTH_NAMES[mo.toLowerCase()], Number(dd), yy));
  take(new RegExp('\\s' + pre + '(' + months + ')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(\\d{4}))?(?=\\s)', 'gi'), (m, mo, dd, yy) => fixYear(MONTH_NAMES[mo.toLowerCase()], Number(dd), yy));
  take(new RegExp('\\s' + pre + '(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{2,4}))?(?=\\s)', 'g'), (m, dd, mm, yy) => fixYear(Number(mm) - 1, Number(dd), yy));

  if (out.due_time && !out.due_date) out.due_date = t;
  out.title = s.replace(/\s+(by|on|due)\s*$/i, ' ').replace(/\s+/g, ' ').trim();
  return out;
}

/* ── how a mission's deadline reads ── */
function dueInfo(m) {
  if (!m.due_date) return null;
  const t = todayStr(), d = daysBetween(t, m.due_date), tm = fmtTime(m.due_time);
  const full = fmtDate(m.due_date) + (tm ? ' at ' + tm : '');
  if (m.status === 'done') return { text: dateOf(m.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), cls: 'neutral', full };
  if (d < 0) return { text: d === -1 ? 'Yesterday' : Math.abs(d) + ' days late', cls: 'bad', full: full + ', ' + Math.abs(d) + (d === -1 ? ' day' : ' days') + ' ago' };
  if (d === 0) {
    const late = tm && tm < new Date().toTimeString().slice(0, 5);
    return { text: (tm ? tm : 'Today') + (late ? ', late' : ''), cls: late ? 'bad' : 'gold', full: 'Today' + (tm ? ' at ' + tm : '') };
  }
  if (d === 1) return { text: 'Tomorrow' + (tm ? ' ' + tm : ''), cls: 'accent', full: full + ', in 1 day' };
  const label = d < 7 ? dateOf(m.due_date).toLocaleDateString('en-GB', { weekday: 'short' })
    : dateOf(m.due_date).toLocaleDateString('en-GB', d > 300 ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  return { text: label + (tm ? ' ' + tm : ''), cls: 'neutral', full: full + ', in ' + d + ' days' };
}
function mBucket(m, t) {
  if (!m.due_date) return 'none';
  const d = daysBetween(t, m.due_date);
  if (d < 0) return 'overdue';
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  const endWeek = shiftDays(startOfWeek(t), 6);
  if (m.due_date <= endWeek) return 'week';
  if (m.due_date <= shiftDays(endWeek, 7)) return 'next';
  return 'later';
}
export const mSort = (a, b) =>
  (a.due_date || '9999').localeCompare(b.due_date || '9999') ||
  (fmtTime(a.due_time) || '99').localeCompare(fmtTime(b.due_time) || '99') ||
  (a.priority - b.priority) || (a.status === 'doing' ? -1 : 0) - (b.status === 'doing' ? -1 : 0) ||
  (a.created_at || '').localeCompare(b.created_at || '');
const doneDay = m => m.done_at ? new Date(m.done_at).toLocaleDateString('en-CA') : null;
export function missionCounts() {
  const t = todayStr(), open = cache.missions.filter(m => m.status !== 'done');
  return {
    open: open.length,
    overdue: open.filter(m => m.due_date && m.due_date < t).length,
    today: open.filter(m => m.due_date === t).length,
    week: open.filter(m => m.due_date && m.due_date > t && m.due_date <= shiftDays(t, 7)).length,
    doneWeek: cache.missions.filter(m => m.status === 'done' && doneDay(m) && doneDay(m) >= shiftDays(t, -6)).length,
    todayAll: cache.missions.filter(m => m.due_date === t).length,
    todayDone: cache.missions.filter(m => m.due_date === t && m.status === 'done').length,
  };
}
export function paintNavBadge() {
  const c = missionCounts(), n = c.overdue + c.today;
  document.querySelectorAll('[data-nav="missions"], [data-more]').forEach(b => {
    let badge = b.querySelector('.nav-badge');
    if (!n) { badge?.remove(); return; }
    if (!badge) { badge = h('span', { class: 'nav-badge' }); b.appendChild(badge); }
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.classList.toggle('late', c.overdue > 0);
    badge.setAttribute('aria-label', (c.overdue ? c.overdue + ' overdue, ' : '') + c.today + ' due today');
  });
}

/* ── done, undo and repeat ── */
async function setMissionStatus(m, status) {
  if (status === m.status) return;
  if (status === 'done') return completeMission(m);
  const was = m.status;
  await mPatch(m.id, { status, done_at: null });
  if (was === 'done') toast('Back on your list');
}
/* A one off mission moves to Done.
   A repeating mission stays as one row: ticking it marks this time as done and moves its date
   to the next time. It never goes to Done unless you finish it for good. */
const REPEAT_NOW = { daily: 'today', weekly: 'this week', monthly: 'this month' };
async function completeMission(m, { forGood = false } = {}) {
  if (m.status === 'done') return setMissionStatus(m, 'todo');
  const before = { status: m.status, done_at: m.done_at || null, due_date: m.due_date, repeat: m.repeat || null, steps: (m.steps || []).map(x => ({ ...x })) };
  const undo = { label: 'Undo', onclick: () => mPatch(m.id, before) };
  if (m.repeat && m.due_date && !forGood) {
    const next = nextDue(m.due_date, m.repeat);
    mUi.flash = m.id;
    const ok = await mPatch(m.id, { due_date: next, status: 'todo', done_at: new Date().toISOString(), steps: before.steps.map(x => ({ ...x, done: false })) });
    if (!ok) return;
    return toast('Done for ' + (before.due_date <= todayStr() ? REPEAT_NOW[m.repeat] : 'this time') + '. Next time is ' + dayPhrase(next), 'ok', [undo,
      { label: 'Finish for good', onclick: async () => { await mPatch(m.id, before); finishForGood(cache.missions.find(x => x.id === m.id)); } }]);
  }
  const ok = await mPatch(m.id, { status: 'done', done_at: new Date().toISOString(), repeat: null });
  if (ok) toast(before.repeat ? 'Finished for good. It will not repeat again 🎉' : 'Done. Nice work 🎉', 'ok', undo);
}
const finishForGood = m => m && completeMission(m, { forGood: true });
async function deleteMission(m) {
  const copy = { ...m };
  const gone = await mDelete(m.id);
  if (gone) toast('Mission deleted', 'ok', { label: 'Undo', onclick: () => mInsert([copy]) });
}
async function clearDone() {
  const done = cache.missions.filter(m => m.status === 'done');
  if (!done.length) return;
  if (!confirm('Remove all ' + done.length + ' finished missions? You can undo this for a few seconds.')) return;
  const copies = done.map(m => ({ ...m }));
  const gone = await mDelete(done.map(m => m.id));
  if (gone) toast('Cleared ' + gone.length + ' finished', 'ok', { label: 'Undo', onclick: () => mInsert(copies) });
}

/* ── add to phone calendar (.ics) so it can remind you ── */
function icsFor(m) {
  const esc = v => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, x => '\\' + x);
  const ymd = d => d.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FD Finance//Missions//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    'UID:' + m.id + '@ledger', 'DTSTAMP:' + stamp];
  const tm = fmtTime(m.due_time);
  if (tm) {
    const start = dateOf(m.due_date); start.setHours(Number(tm.slice(0, 2)), Number(tm.slice(3, 5)), 0, 0);
    const end = new Date(start.getTime() + 3600000);
    const f = d => iso(d).replace(/-/g, '') + 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00';
    lines.push('DTSTART:' + f(start), 'DTEND:' + f(end));
  } else lines.push('DTSTART;VALUE=DATE:' + ymd(m.due_date), 'DTEND;VALUE=DATE:' + ymd(shiftDays(m.due_date, 1)));
  if (m.repeat) lines.push('RRULE:FREQ=' + { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY' }[m.repeat]);
  const steps = (m.steps || []).map(st => (st.done ? '[x] ' : '[ ] ') + st.text).join('\n');
  lines.push('SUMMARY:' + esc((M_AREAS[m.area]?.[0] || '') + ' ' + m.title),
    'DESCRIPTION:' + esc([m.notes, steps].filter(Boolean).join('\n\n')),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(m.title), 'TRIGGER:' + (tm ? '-PT1H' : '-PT15H'), 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}
function downloadIcs(m) {
  if (!m.due_date) return toast('Give it a date first', 'error');
  const blob = new Blob([icsFor(m)], { type: 'text/calendar' });
  const a = h('a', { href: URL.createObjectURL(blob), download: (m.title || 'mission').replace(/[^\p{L}\d]+/gu, '-').slice(0, 40) + '.ics' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Calendar file ready. Open it to add a reminder');
}

/* ── page ── */
export function renderMissions({ quiet = false } = {}) {
  const root = beginView('missions');
  if (quiet) root.classList.remove('view-enter');
  root.appendChild(pageHead('missions', { label: 'Mission', onclick: () => openMissionSheet(null, mPreset()) }));
  const c = missionCounts(), t = todayStr();

  /* where they are saved */
  if (mStore === 'local') root.appendChild(h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '💾'),
    h('div', null,
      h('div', { class: 'callout-title' }, 'Saved on this device for now'),
      h('p', null, 'Everything works already, but missions live only in this browser. Run the setup once in Supabase and they sync to your phone and laptop.'),
      h('div', { class: 'filter-line', style: { marginTop: '10px' } },
        h('button', { class: 'btn btn-primary sm', onclick: openMissionSetupSheet }, 'Set up sync'),
        h('button', { class: 'btn btn-ghost sm', onclick: copySetupSql }, 'Copy SQL')))));
  else if (localMissions().length) root.appendChild(h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '☁️'),
    h('div', null,
      h('div', { class: 'callout-title' }, localMissions().length + ' missions are still only on this device'),
      h('p', null, 'Sync is ready now. Move them to your account so your other devices see them too.'),
      h('button', { class: 'btn btn-primary sm', style: { marginTop: '10px' }, onclick: e => moveLocalMissionsUp(e.currentTarget) }, 'Move them up'))));
  if (mLoadErr) root.appendChild(h('div', { class: 'hint box', style: { marginBottom: '16px' } }, '⚠️ Could not load missions: ' + mLoadErr));

  /* summary */
  let line;
  if (!cache.missions.length) line = 'Write down what is coming up. Deadlines, tasks, anything you do not want to forget.';
  else {
    const bits = [];
    if (c.overdue) bits.push(c.overdue + ' overdue');
    if (c.today) bits.push(c.today + ' due today');
    line = bits.length ? 'You have ' + bits.join(' and ') + '.' : c.week ? (c.todayDone ? 'Today is done. ' : 'Nothing due today. ') + c.week + ' coming up in the next 7 days.' : c.open ? 'All clear for now. Nothing due in the next 7 days.' : 'Everything is done. Enjoy it.';
  }
  const pctToday = c.todayAll ? c.todayDone / c.todayAll * 100 : 0;
  root.appendChild(h('div', { class: 'm-summary' },
    h('div', { class: 'm-line' }, line),
    c.todayAll ? h('div', { class: 'm-today' },
      h('span', null, 'Today ' + c.todayDone + ' of ' + c.todayAll + ' done'),
      h('div', { class: 'm-bar' }, h('i', { class: 'grow-x', style: { width: pctToday + '%' } }))) : null));
  root.appendChild(h('div', { class: 'stats four' },
    stat('Overdue', h('span', { class: c.overdue ? 'neg' : '' }, String(c.overdue)), c.overdue ? 'needs you first' : 'nothing late'),
    stat('Due today', String(c.today), c.today ? 'still to do' : 'nothing left today'),
    stat('Next 7 days', String(c.week), 'coming up'),
    stat('Done this week', h('span', { class: c.doneWeek ? 'pos' : '' }, String(c.doneWeek)), 'last 7 days')));

  root.appendChild(quickAddPanel());

  /* view switch, search, areas */
  const search = h('input', { class: 'input m-search', id: 'mSearch', type: 'search', placeholder: '🔍 Search', value: mUi.q, 'aria-label': 'Search missions', autocomplete: 'off' });
  let bodyRef = missionsBody(), st;
  search.addEventListener('input', () => { mUi.q = search.value; clearTimeout(st); st = setTimeout(() => { const n = missionsBody(); bodyRef.replaceWith(n); bodyRef = n; }, 120); });
  root.appendChild(h('div', { class: 'm-toolbar' },
    seg([['list', '☰ List'], ['board', '▦ Board'], ['cal', '📅 Calendar']], mUi.view, v => { mUi.view = v; save('ledger.mView', v); renderMissions({ quiet: true }); }),
    search));
  const openByArea = {};
  cache.missions.forEach(m => { if (m.status !== 'done') openByArea[m.area] = (openByArea[m.area] || 0) + 1; });
  root.appendChild(h('div', { class: 'scroller m-areas', role: 'radiogroup', 'aria-label': 'Area' },
    h('button', { class: 'pill' + (mUi.area === 'all' ? ' on' : ''), role: 'radio', 'aria-checked': mUi.area === 'all', onclick: () => { mUi.area = 'all'; renderMissions({ quiet: true }); } }, 'All', h('span', { class: 'm-count' }, String(c.open))),
    Object.entries(M_AREAS).filter(([k]) => openByArea[k] || mUi.area === k || ['uni', 'work', 'personal'].includes(k)).map(([k, [e, l]]) =>
      h('button', { class: 'pill' + (mUi.area === k ? ' on' : ''), role: 'radio', 'aria-checked': mUi.area === k, onclick: () => { mUi.area = mUi.area === k ? 'all' : k; renderMissions({ quiet: true }); } },
        h('span', { class: 'emo', 'aria-hidden': 'true' }, e), l, openByArea[k] ? h('span', { class: 'm-count' }, String(openByArea[k])) : null))));
  root.appendChild(bodyRef);

  if (mUi.refocusQuick) { mUi.refocusQuick = false; requestAnimationFrame(() => $('mQuick')?.focus()); }
  mUi.flash = null;
}
function mPreset() {
  const p = {};
  if (mUi.area !== 'all') p.area = mUi.area;
  if (mUi.view === 'cal') p.due_date = mUi.day;
  return p;
}
function mFiltered() {
  const q = mUi.q.trim().toLowerCase();
  return cache.missions.filter(m => (mUi.area === 'all' || m.area === mUi.area) &&
    (!q || [m.title, m.notes, ...(m.steps || []).map(s2 => s2.text), M_AREAS[m.area]?.[1]].join(' ').toLowerCase().includes(q)));
}
function missionsBody() {
  if (mUi.view === 'board') return boardView();
  if (mUi.view === 'cal') return calendarView();
  return listView();
}

function quickAddPanel() {
  const inp = h('input', { class: 'm-qa-input', id: 'mQuick', type: 'text', maxlength: 200, autocomplete: 'off', enterkeyhint: 'done',
    placeholder: 'Add a mission, like “Ethics form fri 5pm #uni !”', 'aria-label': 'Add a mission' });
  const preview = h('div', { class: 'm-qa-preview', 'aria-live': 'polite' });
  const addBtn = h('button', { class: 'btn btn-primary sm', type: 'button' }, 'Add');
  const moreBtn = h('button', { class: 'btn btn-ghost sm', type: 'button', title: 'Open with more options' }, 'Details');
  const parsed = () => {
    const p = parseQuick(inp.value), d = mPreset();
    return { ...d, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null && v !== '')), title: p.title };
  };
  const paint = () => {
    clear(preview);
    if (!inp.value.trim()) { preview.hidden = true; return; }
    const p = parsed(); preview.hidden = false;
    const a = M_AREAS[p.area || 'personal'];
    append(preview, [
      h('span', { class: 'chip neutral' }, a[0] + ' ' + a[1]),
      p.due_date ? h('span', { class: 'chip accent' }, '📅 ' + mDayTitle(p.due_date) + (p.due_time ? ' ' + p.due_time : '')) : h('span', { class: 'chip neutral' }, 'No date'),
      p.priority === 1 ? h('span', { class: 'chip bad' }, '🔴 High') : p.priority === 3 ? h('span', { class: 'chip neutral' }, 'Low') : null,
      p.title ? null : h('span', { class: 'chip bad' }, 'Add a few words')]);
  };
  const add = async () => {
    const p = parsed();
    if (!p.title) return shake(inp);
    const row = { area: 'personal', ...p, id: uid() };
    inp.value = ''; paint();
    mUi.flash = row.id; mUi.refocusQuick = true;
    const made = await mInsert([row]);
    if (made) toast('Added' + (row.due_date ? ', due ' + dayPhrase(row.due_date) : ''), 'ok', { label: 'Undo', onclick: () => mDelete(row.id) });
  };
  inp.addEventListener('input', paint);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { inp.value = ''; paint(); inp.blur(); } });
  addBtn.addEventListener('click', add);
  moreBtn.addEventListener('click', () => { const p = parsed(); inp.value = ''; paint(); openMissionSheet(null, p); });
  paint();
  return h('div', { class: 'm-qa' },
    h('div', { class: 'm-qa-row' }, h('span', { class: 'emo m-qa-emo', 'aria-hidden': 'true' }, '🎯'), inp, h('div', { class: 'm-qa-btns' }, moreBtn, addBtn)),
    preview,
    h('div', { class: 'm-qa-help' }, 'Tip: add a day (today, tomorrow, fri, 12 nov, in 3 days), a time (5pm), a tag (#uni #work #personal #health #money #home) and ! for high priority.',
      h('span', { class: 'k' }, ' Press ', h('kbd', null, 'N'), ' to jump here.')));
}

export function missionRow(m) {
  const done = m.status === 'done';
  const steps = m.steps || [], sd = steps.filter(x => x.done).length;
  const due = dueInfo(m), area = M_AREAS[m.area] || M_AREAS.other;
  const row = h('div', { class: 'm-row' + (done ? ' done' : '') + (mUi.flash === m.id ? ' row-new' : ''), tabindex: '0', role: 'button', 'aria-label': 'Open ' + m.title,
    onclick: () => openMissionSheet(m), onkeydown: e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); openMissionSheet(m); } } });
  const rep = m.repeat && m.due_date && !done;
  const tip = done ? 'Mark as not done' : rep ? 'Done for ' + (m.due_date <= todayStr() ? REPEAT_NOW[m.repeat] : 'this time') + '. It moves to ' + dayPhrase(nextDue(m.due_date, m.repeat)) : 'Mark as done';
  const check = h('button', { class: 'm-check pri-' + m.priority + (done ? ' on' : '') + (rep ? ' rep' : ''), role: 'checkbox', 'aria-checked': done, 'aria-label': tip + ': ' + m.title, title: tip,
    onclick: e => {
      e.stopPropagation();
      if (done || rep) return completeMission(m);
      row.classList.add('completing');
      setTimeout(() => completeMission(m), 420);
    } }, h('i', { 'aria-hidden': 'true' }, rep ? '' : '✓'));
  const stepsOpen = mUi.openSteps.has(m.id);
  const meta = [
    h('span', { class: 'm-area' }, h('i', { style: { background: area[2] } }), area[1]),
    steps.length ? h('button', { class: 'm-steps-chip' + (sd === steps.length ? ' all' : ''), 'aria-expanded': stepsOpen, title: 'Show steps',
      onclick: e => { e.stopPropagation(); stepsOpen ? mUi.openSteps.delete(m.id) : mUi.openSteps.add(m.id); renderMissions({ quiet: true }); } }, '☑ ' + sd + '/' + steps.length) : null,
    m.repeat ? h('span', { class: 'm-rep', title: M_REPEAT[m.repeat] }, '↻ ' + M_REPEAT[m.repeat].toLowerCase()) : null,
    rep && m.done_at ? h('span', null, 'Last done ' + dayPhrase(doneDay(m)).replace(/^on /, '')) : null,
    m.notes ? h('span', { title: 'Has notes' }, '📝') : null,
    done && m.done_at ? h('span', null, 'Done ' + dayPhrase(doneDay(m)).replace(/^on /, '')) : null,
  ];
  row.append(check,
    h('div', { class: 'm-main' },
      h('div', { class: 'm-title' }, m.status === 'doing' ? h('span', { class: 'chip accent sm' }, '⚡ In progress') : null, m.priority === 1 && !done ? h('span', { class: 'm-flag', title: 'High priority' }, '🔴') : null, h('span', null, m.title)),
      h('div', { class: 'm-meta' }, meta)),
    due ? h('span', { class: 'chip m-due ' + due.cls, title: due.full }, due.text) : h('span'));
  if (stepsOpen && steps.length) {
    row.appendChild(h('div', { class: 'm-steps', onclick: e => e.stopPropagation() }, steps.map(stp =>
      h('label', { class: 'm-step-line' + (stp.done ? ' done' : '') },
        h('input', { type: 'checkbox', checked: stp.done || null, onchange: e => mPatch(m.id, { steps: steps.map(x => x.id === stp.id ? { ...x, done: e.target.checked } : x) }) }),
        h('span', null, stp.text)))));
  }
  return row;
}

function listView() {
  const t = todayStr(), rows = mFiltered();
  const open = rows.filter(m => m.status !== 'done').sort(mSort);
  const done = rows.filter(m => m.status === 'done').sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''));
  const wrap = h('div', { class: 'm-list-wrap' });
  if (!cache.missions.length) {
    wrap.appendChild(h('div', { class: 'list' }, empty('🎯', 'No missions yet. Type one in the box above and press Enter.', { label: 'Add with details', onclick: () => openMissionSheet(null, mPreset()) })));
    return wrap;
  }
  if (!open.length && !done.length) { wrap.appendChild(h('div', { class: 'list' }, empty('🔍', 'Nothing matches. Try another word or area.'))); return wrap; }
  if (!open.length) wrap.appendChild(h('div', { class: 'list' }, empty('🎉', 'Nothing left to do here.')));
  const groups = new Map(M_BUCKETS.map(([k]) => [k, []]));
  open.forEach(m => groups.get(mBucket(m, t)).push(m));
  const list = h('div', { class: 'list' });
  M_BUCKETS.forEach(([k, label]) => {
    const g = groups.get(k); if (!g.length) return;
    const note = k === 'today' ? fmtDay(t) : k === 'tomorrow' ? fmtDay(shiftDays(t, 1)) : g.length + (g.length === 1 ? ' mission' : ' missions');
    list.appendChild(h('div', { class: 'group-head' + (k === 'overdue' ? ' m-late' : '') }, h('span', null, label), h('span', { class: 'gtot' }, note)));
    g.forEach(m => list.appendChild(missionRow(m)));
  });
  if (open.length) wrap.appendChild(list);

  if (done.length) {
    const shownDone = done.slice(0, mUi.doneLimit);
    wrap.appendChild(h('section', { class: 'section' },
      h('div', { class: 'section-head' },
        h('button', { class: 'm-done-toggle', 'aria-expanded': mUi.showDone, onclick: () => { mUi.showDone = !mUi.showDone; save('ledger.mShowDone', mUi.showDone); renderMissions({ quiet: true }); } },
          h('span', { class: 'section-title' }, '✅ Done'), h('span', { class: 'm-count' }, String(done.length)), h('span', { class: 'm-caret' + (mUi.showDone ? ' open' : '') }, '›')),
        mUi.showDone ? h('button', { class: 'btn btn-ghost sm', onclick: clearDone }, 'Clear all done') : null),
      mUi.showDone ? h('div', { class: 'list' }, shownDone.map(missionRow),
        done.length > shownDone.length ? h('button', { class: 'more-btn', onclick: () => { mUi.doneLimit += 30; renderMissions({ quiet: true }); } }, 'Show ' + Math.min(30, done.length - shownDone.length) + ' more') : null) : null));
  }
  return wrap;
}

function boardView() {
  const t = todayStr(), rows = mFiltered();
  const cutoff = shiftDays(t, -14);
  const board = h('div', { class: 'm-board' });
  M_STATUS.forEach(([status, label]) => {
    let items = rows.filter(m => m.status === status);
    let hiddenDone = 0;
    if (status === 'done') {
      items.sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''));
      const recent = items.filter(m => (doneDay(m) || t) >= cutoff); hiddenDone = items.length - recent.length; items = recent;
    } else items.sort(mSort);
    const col = h('div', { class: 'm-col', dataset: { status } },
      h('div', { class: 'm-col-head' }, h('span', null, label), h('span', { class: 'm-count' }, String(items.length))),
      items.map(m => boardCard(m)),
      !items.length ? h('div', { class: 'm-col-empty' }, status === 'doing' ? 'Drag something here when you start it' : status === 'done' ? 'Finished missions land here' : 'Nothing to do') : null,
      hiddenDone ? h('div', { class: 'm-col-empty' }, hiddenDone + ' older ones are in the list view') : null,
      status === 'todo' ? h('button', { class: 'm-col-add', onclick: () => openMissionSheet(null, mPreset()) }, '+ Add a mission') : null);
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drop'); });
    col.addEventListener('dragleave', e => { if (!col.contains(e.relatedTarget)) col.classList.remove('drop'); });
    col.addEventListener('drop', e => {
      e.preventDefault(); col.classList.remove('drop');
      const m = cache.missions.find(x => x.id === e.dataTransfer.getData('text/plain'));
      if (m) setMissionStatus(m, status);
    });
    board.appendChild(col);
  });
  return h('div', null, board, h('div', { class: 'foot-note' }, finePointer() ? 'Drag cards between columns, or use the button on each card.' : 'Swipe sideways to see each column. Use the button on a card to move it along.'));
}
function boardCard(m) {
  const due = dueInfo(m), area = M_AREAS[m.area] || M_AREAS.other, steps = m.steps || [], sd = steps.filter(x => x.done).length;
  const next = m.status === 'todo' ? ['doing', '▶ Start'] : m.status === 'doing' ? ['done', '✓ Done'] : ['todo', '↺ Reopen'];
  const card = h('div', { class: 'm-card pri-' + m.priority + (mUi.flash === m.id ? ' row-new' : ''), draggable: 'true', tabindex: '0', role: 'button', 'aria-label': 'Open ' + m.title,
    onclick: () => openMissionSheet(m), onkeydown: e => { if (e.key === 'Enter' && e.target === card) openMissionSheet(m); } },
    h('div', { class: 'm-card-title' }, m.priority === 1 && m.status !== 'done' ? h('span', { class: 'm-flag' }, '🔴') : null, m.title),
    steps.length ? h('div', { class: 'm-bar sm' }, h('i', { style: { width: (sd / steps.length * 100) + '%' } })) : null,
    h('div', { class: 'm-card-foot' },
      h('span', { class: 'm-area' }, h('i', { style: { background: area[2] } }), area[1]),
      steps.length ? h('span', { class: 'm-meta-txt' }, '☑ ' + sd + '/' + steps.length) : null,
      due ? h('span', { class: 'chip sm ' + due.cls, title: due.full }, due.text) : null,
      h('button', { class: 'm-move', onclick: e => { e.stopPropagation(); setMissionStatus(m, next[0]); } }, next[1])));
  card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', m.id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
  card.addEventListener('dragend', () => card.classList.remove('dragging'));
  return card;
}

function calendarView() {
  const t = todayStr(), ym = mUi.month, mb = monthBounds(ym), rows = mFiltered();
  const byDay = new Map();
  rows.forEach(m => { if (m.due_date) { if (!byDay.has(m.due_date)) byDay.set(m.due_date, []); byDay.get(m.due_date).push(m); } });
  byDay.forEach(v => v.sort(mSort));
  const grid = h('div', { class: 'm-cal' }, WEEKDAYS.map(d => h('div', { class: 'heat-dow' }, d)));
  let d = startOfWeek(mb.first);
  const end = shiftDays(startOfWeek(mb.last), 6);
  while (d <= end) {
    const day = d, items = byDay.get(day) || [], open = items.filter(m => m.status !== 'done');
    const late = day < t && open.length;
    const cell = h('button', { type: 'button', class: 'm-day' + (day.slice(0, 7) !== ym ? ' out' : '') + (day === t ? ' today' : '') + (day === mUi.day ? ' sel' : '') + (late ? ' late' : ''),
      'aria-label': fmtDay(day) + (items.length ? ', ' + items.length + ' missions' : ''), 'aria-pressed': day === mUi.day,
      onclick: () => { mUi.day = day; if (day.slice(0, 7) !== mUi.month) mUi.month = day.slice(0, 7); renderMissions({ quiet: true }); } },
      h('span', { class: 'm-dnum' }, String(Number(day.slice(8)))),
      items.length ? h('span', { class: 'm-dots', 'aria-hidden': 'true' }, items.slice(0, 4).map(m => h('i', { class: m.status === 'done' ? 'done' : '', style: { background: (M_AREAS[m.area] || M_AREAS.other)[2] } }))) : null,
      items.length ? h('span', { class: 'm-dtitles', 'aria-hidden': 'true' }, items.slice(0, 3).map(m => h('span', { class: 'm-dt' + (m.status === 'done' ? ' done' : ''), style: { borderColor: (M_AREAS[m.area] || M_AREAS.other)[2] } }, m.title)),
        items.length > 3 ? h('span', { class: 'm-dmore' }, '+' + (items.length - 3) + ' more') : null) : null);
    grid.appendChild(cell);
    d = shiftDays(d, 1);
  }
  const sel = (byDay.get(mUi.day) || []);
  const noDate = rows.filter(m => !m.due_date && m.status !== 'done').length;
  return h('div', { class: 'grid-2' },
    h('div', { class: 'panel' },
      h('div', { class: 'month-nav' },
        h('div', { class: 't' }, monthLabel(ym)),
        h('div', { class: 'btns' },
          ym !== t.slice(0, 7) ? h('button', { class: 'btn btn-soft sm', onclick: () => { mUi.month = t.slice(0, 7); mUi.day = t; renderMissions({ quiet: true }); } }, 'Today') : null,
          h('button', { class: 'nav-btn', 'aria-label': 'Previous month', onclick: () => { mUi.month = addMonths(mUi.month, -1); renderMissions({ quiet: true }); } }, '‹'),
          h('button', { class: 'nav-btn', 'aria-label': 'Next month', onclick: () => { mUi.month = addMonths(mUi.month, 1); renderMissions({ quiet: true }); } }, '›'))),
      grid,
      noDate ? h('div', { class: 'foot-note' }, noDate + (noDate === 1 ? ' open mission has' : ' open missions have') + ' no date, so they only show in the list.') : null),
    h('div', null,
      h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, mDayTitle(mUi.day)), h('div', { class: 'section-note' }, fmtDate(mUi.day))),
        h('button', { class: 'btn btn-soft sm', onclick: () => openMissionSheet(null, { ...mPreset(), due_date: mUi.day }) }, '+ Add for this day')),
      h('div', { class: 'list' }, sel.length ? sel.map(missionRow) : empty('🗓️', 'Nothing due on this day.'))));
}

/* ── add or edit a mission ── */
export function openMissionSheet(existing, preset = {}) {
  const m = existing
    ? { ...existing, steps: (existing.steps || []).map(x => ({ ...x })) }
    : { title: '', notes: '', area: 'personal', priority: 2, status: 'todo', due_date: null, due_time: null, repeat: null, steps: [], ...preset };
  const title = h('input', { class: 'input m-title-input', type: 'text', maxlength: 200, value: m.title || '', placeholder: 'What do you need to do?', enterkeyhint: 'done' });
  const notes = h('textarea', { class: 'textarea', maxlength: 4000, value: m.notes || '', placeholder: 'Links, details, who to email' });
  const date = input({ type: 'date', value: m.due_date || '' });
  const time = input({ type: 'time', value: fmtTime(m.due_time) });

  const areaGrid = h('div', { class: 'pill-grid' });
  const paintArea = () => { clear(areaGrid); Object.entries(M_AREAS).forEach(([k, [e, l]]) => areaGrid.appendChild(h('button', { type: 'button', class: 'pill' + (m.area === k ? ' on' : ''), onclick: () => { m.area = k; paintArea(); } }, h('span', { class: 'emo', 'aria-hidden': 'true' }, e), l))); };
  const dateGrid = h('div', { class: 'pill-grid' });
  const paintDates = () => { clear(dateGrid); quickDates().forEach(([v, l]) => dateGrid.appendChild(h('button', { type: 'button', class: 'pill' + ((date.value || '') === v ? ' on' : ''), onclick: () => { date.value = v; if (!v) time.value = ''; paintDates(); } }, l))); };
  date.addEventListener('change', paintDates);
  const repGrid = h('div', { class: 'pill-grid' });
  const paintRep = () => { clear(repGrid); [['', 'No repeat'], ...Object.entries(M_REPEAT)].forEach(([v, l]) => repGrid.appendChild(h('button', { type: 'button', class: 'pill' + ((m.repeat || '') === v ? ' on' : ''), onclick: () => { m.repeat = v || null; paintRep(); } }, v ? '↻ ' + l : l))); };

  /* steps */
  const stepsBox = h('div', { class: 'm-steps-edit' });
  const newStep = input({ type: 'text', maxlength: 200, placeholder: '+ Add a step, then press Enter', enterkeyhint: 'enter' });
  const paintSteps = () => {
    clear(stepsBox);
    m.steps.forEach((stp, i) => {
      const txt = h('input', { class: 'm-step-input' + (stp.done ? ' done' : ''), type: 'text', value: stp.text, maxlength: 200, 'aria-label': 'Step ' + (i + 1) });
      txt.addEventListener('input', () => { stp.text = txt.value; });
      txt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); newStep.focus(); } });
      stepsBox.appendChild(h('div', { class: 'm-step-edit' },
        h('input', { type: 'checkbox', checked: stp.done || null, 'aria-label': 'Step done', onchange: e => { stp.done = e.target.checked; paintSteps(); } }),
        txt,
        i > 0 ? h('button', { type: 'button', class: 'icon-btn plain', 'aria-label': 'Move up', title: 'Move up', onclick: () => { [m.steps[i - 1], m.steps[i]] = [m.steps[i], m.steps[i - 1]]; paintSteps(); } }, '↑') : h('span'),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove step', onclick: () => { m.steps.splice(i, 1); paintSteps(); } }, '✕')));
    });
    stepsLabel.textContent = m.steps.length ? 'Steps, ' + m.steps.filter(x => x.done).length + ' of ' + m.steps.length + ' done' : 'Steps';
  };
  const stepsLabel = h('span', { class: 'field-label' }, 'Steps');
  newStep.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = newStep.value.trim(); if (!v) return;
    m.steps.push({ id: uid(), text: v, done: false }); newStep.value = ''; paintSteps();
  });
  paintArea(); paintDates(); paintRep(); paintSteps();

  const saveBtn = h('button', { class: 'btn btn-primary block' }, existing ? 'Save changes' : 'Add mission');
  const doSave = async () => {
    const tt = title.value.trim();
    if (!tt) return shake(title);
    const leftover = newStep.value.trim();
    if (leftover) m.steps.push({ id: uid(), text: leftover, done: false });
    let due_date = date.value || null;
    if (m.repeat && !due_date) due_date = todayStr();
    const fields = { title: tt, notes: notes.value.trim() || null, area: m.area, priority: m.priority, status: m.status,
      due_date, due_time: due_date && time.value ? time.value : null, repeat: m.repeat || null, steps: m.steps.filter(x => x.text.trim()) };
    saveBtn.disabled = true;
    if (existing) {
      const becameDone = fields.status === 'done' && existing.status !== 'done';
      const { status, ...rest } = fields;
      const ok = await mPatch(existing.id, becameDone ? rest : { ...rest, status, done_at: status === 'done' ? existing.done_at : null });
      saveBtn.disabled = false;
      if (!ok) return;
      closeSheet();
      if (becameDone) finishForGood(cache.missions.find(x => x.id === existing.id)); else toast('Saved');
    } else {
      const id = uid(); mUi.flash = id;
      const made = await mInsert([{ ...fields, id, done_at: fields.status === 'done' ? new Date().toISOString() : null }]);
      saveBtn.disabled = false;
      if (!made) return;
      closeSheet(); toast('Mission added');
    }
  };
  saveBtn.addEventListener('click', doSave);
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doSave(); } });

  const body = h('div', { onkeydown: e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doSave(); } } },
    field('Mission', title),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Area'), areaGrid),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Priority'),
      seg([['1', '🔴 High'], ['2', 'Normal'], ['3', 'Low']], String(m.priority), v => { m.priority = Number(v); }, { full: true })),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Deadline'), dateGrid),
    h('div', { class: 'field-row' }, field('Date', date), field('Time, if any', time)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Repeat'), repGrid,
      h('div', { class: 'hint', style: { marginTop: '8px' } }, 'A repeating mission stays on your list. Ticking it marks this time as done and moves it to the next date. Set Status to Done to finish it for good.')),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Status'),
      seg(M_STATUS.map(([k, l]) => [k, l]), m.status, v => { m.status = v; }, { full: true, cls: 'm-status-seg' })),
    h('div', { class: 'field' }, stepsLabel, stepsBox, newStep),
    field('Notes', notes),
    existing ? h('div', { class: 'm-sheet-tools' },
      h('button', { type: 'button', class: 'btn btn-ghost sm', onclick: () => downloadIcs({ ...existing, title: title.value.trim() || existing.title, due_date: date.value || null, due_time: time.value || null, repeat: m.repeat, steps: m.steps, notes: notes.value }) }, '📅 Add to calendar'),
      h('button', { type: 'button', class: 'btn btn-ghost sm', onclick: () => { closeSheet(true); openMissionSheet(null, { ...m, title: (title.value.trim() || m.title) + ' (copy)', status: 'todo', steps: m.steps.map(x => ({ ...x, id: uid(), done: false })), id: undefined, done_at: null, created_at: undefined }); } }, '⧉ Duplicate'),
      h('button', { type: 'button', class: 'btn btn-ghost sm m-del', onclick: () => { closeSheet(); deleteMission(existing); } }, '🗑 Delete')) : null,
    existing ? h('div', { class: 'hint', style: { marginTop: '12px' } }, 'Added ' + fmtDate((existing.created_at || new Date().toISOString()).slice(0, 10)) + (existing.done_at ? (existing.status === 'done' ? '. Finished ' : '. Last done ') + fmtDate(doneDay(existing)) + '.' : '.') + ' Ctrl and Enter saves.') : null);
  openSheet(existing ? 'Edit mission' : 'New mission', body, { onOpen: () => title.focus(), footer: saveBtn });
}

function copySetupSql() {
  const done = () => toast('SQL copied. Paste it in Supabase, SQL Editor');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(MISSIONS_SQL).then(done, () => openMissionSetupSheet());
  else openMissionSetupSheet();
}
function openMissionSetupSheet() {
  const pre = h('pre', { class: 'm-sql' }, MISSIONS_SQL);
  openSheet('Sync missions', h('div', null,
    h('ol', { class: 'm-steps-howto' },
      h('li', null, 'Open your project on supabase.com.'),
      h('li', null, 'Go to SQL Editor and click New query.'),
      h('li', null, 'Paste the text below and press Run.'),
      h('li', null, 'Come back here and tap Check again.')),
    pre,
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'This makes one new table called missions. Only your account can read or change its rows, the same as your expenses. Nothing else is touched.')),
    { footer: h('div', { class: 'foot-row' },
      h('button', { class: 'btn btn-ghost', onclick: copySetupSql }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async e => {
        e.currentTarget.disabled = true; await loadMissions(); closeSheet();
        if (mStore === 'db') toast('Sync is on'); else toast('Still no missions table. Run the SQL, then try again', 'error');
        missionsChanged();
      } }, 'Check again')) });
}

/* N jumps to the quick add, / to search, on the Missions page */
document.addEventListener('keydown', e => {
  if (ui.view !== 'missions' || openSheetEl || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); $('mQuick')?.focus(); }
  else if (e.key === '/') { e.preventDefault(); $('mSearch')?.focus(); }
});
