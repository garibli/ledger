/* Calendar page. */
import { WEEKDAYS, db } from '../core/config.js';
import { cache, ui, user } from '../core/state.js';
import { $, append, clear, h, shake } from '../core/dom.js';
import { money, num, parseAmount } from '../core/format.js';
import {
  addMonths, dateOf, daysBetween, fmtDate, fmtDay, iso, monthBounds, monthLabel, shiftDays, startOfWeek, todayStr
} from '../core/dates.js';
import { load, save } from '../core/storage.js';
import { base, conv, ratesReady } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { curPicker, emojiFor, empty, field, input, pageHead, section, seg } from '../ui/components.js';
import { beginView, go } from '../core/nav.js';
import { renderAll } from '../core/data.js';
import { EXP_CURS, entryRow } from './expenses.js';
import { resetLayers } from '../features/layers.js';
import { inBase } from '../features/runway.js';
import { M_AREAS, dayPhrase, fmtTime, mDayTitle, missionRow, openMissionSheet, parseQuick } from './missions.js';
import { mDelete, mInsert, uid } from './pass.js';
import { copyText } from './trips.js';

/* ══════════════════════════ calendar ══════════════════════════
   One place for everything with a date: your missions, events, birthdays, deadlines,
   money dates (rent due, scholarship arriving), trips and planned payments.
   Click a day and type to add a mission for that day. */
const EV_KINDS = {
  event:    { emo: '📅', name: 'Event',      color: 'var(--accent)', hint: 'Dinner with friends' },
  birthday: { emo: '🎂', name: 'Birthday',   color: '#F27BA8',       hint: 'A friend’s birthday' },
  deadline: { emo: '⏰', name: 'Deadline',   color: '#F5A524',       hint: 'Paper deadline' },
  money:    { emo: '💷', name: 'Money date', color: '#22C08A',       hint: 'Scholarship arrives' },
};
const EV_REPEAT = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
const EVENTS_SQL = `-- FD Finance: calendar events. Run this once in Supabase, SQL Editor, New query.
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  kind text not null default 'event' check (kind in ('event', 'birthday', 'deadline', 'money')),
  date date not null,
  time time,
  repeat text check (repeat is null or repeat in ('weekly', 'monthly', 'yearly')),
  amount numeric,
  currency text,
  flow text check (flow is null or flow in ('in', 'out')),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists events_user_date on public.events (user_id, date);
alter table public.events enable row level security;
drop policy if exists "events are yours" on public.events;
create policy "events are yours" on public.events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`;

let evStore = 'db', evLoadErr = null;
export const calUi = { month: todayStr().slice(0, 7), day: todayStr(), focus: false };
const localEvents = () => load('ledger.events', []);
const isMissingEvTable = e => ['PGRST205', '42P01', 'PGRST106'].includes(e?.code) || /events/i.test(e?.message || '') && /(could not find|does not exist|schema cache)/i.test(e?.message || '');
const normEvent = ev => ({ ...ev, time: ev.time ? String(ev.time).slice(0, 5) : null, repeat: EV_REPEAT[ev.repeat] ? ev.repeat : null, kind: EV_KINDS[ev.kind] ? ev.kind : 'event',
  amount: ev.amount == null || ev.amount === '' ? null : num(ev.amount) });
export async function loadEvents() {
  let res;
  try { res = await db.from('events').select('*').order('date'); }
  catch (e) { res = { error: { message: e?.message || 'network error' } }; }
  if (res.error) {
    if (isMissingEvTable(res.error)) { evStore = 'local'; evLoadErr = null; cache.events = localEvents().map(normEvent); }
    else { evLoadErr = res.error.message; if (evStore === 'local') cache.events = localEvents().map(normEvent); }
    return;
  }
  evStore = 'db'; evLoadErr = null;
  cache.events = (res.data || []).map(normEvent);
}
function eventsChanged() { if (evStore === 'local') save('ledger.events', cache.events); resetLayers(); renderAll(); }
const evDbRow = ev => { const r = { ...ev }; delete r._occ; if (!r.time) r.time = null; return r; };
async function evSave(ev) {
  const isNew = !ev.id || !cache.events.some(x => x.id === ev.id);
  const row = normEvent({ ...ev, id: ev.id || uid() });
  const before = cache.events.slice();
  cache.events = isNew ? [...cache.events, row] : cache.events.map(x => x.id === row.id ? row : x);
  eventsChanged();
  if (evStore === 'local') return row;
  const q = isNew ? db.from('events').insert([evDbRow({ ...row, user_id: user.id })]) : db.from('events').update(evDbRow(row)).eq('id', row.id);
  const { error } = await q;
  if (error) { cache.events = before; eventsChanged(); toast('Could not save: ' + error.message, 'error'); return null; }
  return row;
}
async function evDelete(id) {
  const before = cache.events.slice();
  cache.events = cache.events.filter(x => x.id !== id); eventsChanged();
  if (evStore === 'local') return true;
  const { error } = await db.from('events').delete().eq('id', id);
  if (error) { cache.events = before; eventsChanged(); toast('Could not delete: ' + error.message, 'error'); return false; }
  return true;
}
async function moveLocalEventsUp(btn) {
  const rows = localEvents(); if (!rows.length) return;
  btn.disabled = true; btn.textContent = 'Moving…';
  const { error } = await db.from('events').insert(rows.map(r => evDbRow({ ...normEvent(r), user_id: user.id })));
  if (error) { btn.disabled = false; btn.textContent = 'Try again'; return toast('Could not move them: ' + error.message, 'error'); }
  save('ledger.events', []); toast('Moved ' + rows.length + ' to your account');
  await loadEvents(); renderAll();
}

/* the days an event happens on between two dates, repeats included */
function lastDayOf(y, m) { return new Date(y, m + 1, 0).getDate(); }
function evOccurs(ev, from, to) {
  const start = ev.date, out = [];
  if (!start || start > to) return out;
  if (!ev.repeat) return start >= from ? [start] : out;
  if (ev.repeat === 'weekly') {
    let d = start;
    if (d < from) d = shiftDays(start, Math.ceil(daysBetween(start, from) / 7) * 7);
    for (; d <= to && out.length < 400; d = shiftDays(d, 7)) out.push(d);
    return out;
  }
  const sd = dateOf(start), day = sd.getDate(), mon = sd.getMonth();
  const f = dateOf(from), tt = dateOf(to);
  if (ev.repeat === 'monthly') {
    for (let y = f.getFullYear(), m = f.getMonth(); y < tt.getFullYear() || (y === tt.getFullYear() && m <= tt.getMonth()); m === 11 ? (y++, m = 0) : m++) {
      const d = iso(new Date(y, m, Math.min(day, lastDayOf(y, m))));
      if (d >= start && d >= from && d <= to) out.push(d);
    }
    return out;
  }
  for (let y = f.getFullYear(); y <= tt.getFullYear(); y++) {   /* yearly: 29 Feb falls on 28 Feb in other years */
    const d = iso(new Date(y, mon, Math.min(day, lastDayOf(y, mon))));
    if (d >= start && d >= from && d <= to) out.push(d);
  }
  return out;
}
/* a money date as signed money in currency b: + in, − out */
function evMoney(ev, b = base()) {
  if (ev.kind !== 'money' || !(num(ev.amount) > 0)) return null;
  const v = conv(num(ev.amount), ev.currency || 'GBP', b);
  return Number.isFinite(v) ? (ev.flow === 'in' ? v : -v) : null;
}
const evMoneyText = ev => ev.kind === 'money' && num(ev.amount) > 0 ? (ev.flow === 'in' ? '+' : '−') + money(num(ev.amount), ev.currency || 'GBP') : null;

/* everything on the calendar between two dates, by day */
export function calItems(from, to) {
  const t = todayStr(), byDay = new Map();
  const add = (d, it) => { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(it); };
  cache.missions.forEach(m => { if (m.due_date && m.due_date >= from && m.due_date <= to) add(m.due_date, { k: 'mission', ref: m, time: m.due_time, sort: 1,
    title: m.title, emo: (M_AREAS[m.area] || M_AREAS.other)[0], color: (M_AREAS[m.area] || M_AREAS.other)[2], done: m.status === 'done' }); });
  cache.events.forEach(ev => evOccurs(ev, from, to).forEach(d => add(d, { k: 'event', ref: ev, time: ev.time, sort: ev.kind === 'birthday' ? 0 : 2,
    title: ev.title, emo: EV_KINDS[ev.kind].emo, color: ev.kind === 'money' ? (ev.flow === 'in' ? 'var(--green)' : 'var(--red)') : EV_KINDS[ev.kind].color })));
  cache.entries.forEach(e => { if (e.date > t && e.date >= from && e.date <= to) add(e.date, { k: 'entry', ref: e, sort: 3,
    title: e.description, emo: emojiFor(e), color: e.type === 'income' ? 'var(--green)' : 'var(--red)' }); });
  cache.trips.forEach(tr => {
    if (tr.start_date >= from && tr.start_date <= to) add(tr.start_date, { k: 'trip', ref: tr, sort: 0, title: tr.name + ' starts', emo: tr.emoji || '🧳', color: '#6AA6FF' });
    if (tr.end_date !== tr.start_date && tr.end_date >= from && tr.end_date <= to) add(tr.end_date, { k: 'trip', ref: tr, sort: 0, title: tr.name + ' ends', emo: tr.emoji || '🧳', color: '#6AA6FF' });
  });
  byDay.forEach(v => v.sort((a, b2) => a.sort - b2.sort || (a.time || '99').localeCompare(b2.time || '99')));
  return byDay;
}
const inTrip = d => cache.trips.some(tr => d >= tr.start_date && d <= tr.end_date);

export function calRow(it) {
  if (it.k === 'mission') return missionRow(it.ref);
  if (it.k === 'entry') return entryRow(it.ref);
  if (it.k === 'trip') return h('div', { class: 'row row-edit', onclick: () => go('trips') },
    h('div', { class: 'bubble emo', 'aria-hidden': 'true' }, it.emo), h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, it.title), h('div', { class: 'row-sub' }, 'Trip')), h('span'));
  const ev = it.ref, K = EV_KINDS[ev.kind], amt = evMoneyText(ev);
  const sub = [K.name, ev.time ? fmtTime(ev.time) : null, ev.repeat ? '↻ ' + EV_REPEAT[ev.repeat].toLowerCase() : null].filter(Boolean).join(' · ');
  return h('div', { class: 'row row-edit cal-ev', role: 'button', tabindex: 0, onclick: () => openEventSheet(ev), onkeydown: e => { if (e.key === 'Enter') openEventSheet(ev); } },
    h('div', { class: 'bubble emo', style: { '--tint': it.color }, 'aria-hidden': 'true' }, K.emo),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, ev.title), h('div', { class: 'row-sub' }, sub)),
    amt ? h('div', { class: 'amt' + (ev.flow === 'in' ? ' in' : '') }, amt) : h('span'));
}

export function renderCalendar() {
  const root = beginView('calendar');
  root.appendChild(pageHead('calendar', { label: 'Event', onclick: () => openEventSheet(null, { date: calUi.day }) }));
  const t = todayStr(), ym = calUi.month, mb = monthBounds(ym), b = base(), ready = ratesReady();

  if (evStore === 'local') root.appendChild(h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '💾'),
    h('div', null,
      h('div', { class: 'callout-title' }, 'Events are saved on this device for now'),
      h('p', null, 'Missions and money already show here. Run the calendar setup once in Supabase so your events sync to your phone and laptop too.'),
      h('div', { class: 'filter-line', style: { marginTop: '10px' } },
        h('button', { class: 'btn btn-primary sm', onclick: openEventSetupSheet }, 'Set up sync'),
        h('button', { class: 'btn btn-ghost sm', onclick: () => copyText(EVENTS_SQL) }, 'Copy SQL')))));
  else if (localEvents().length) root.appendChild(h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '☁️'),
    h('div', null, h('div', { class: 'callout-title' }, localEvents().length + ' events are still only on this device'),
      h('button', { class: 'btn btn-primary sm', style: { marginTop: '10px' }, onclick: e => moveLocalEventsUp(e.currentTarget) }, 'Move them up'))));
  if (evLoadErr) root.appendChild(h('div', { class: 'hint box', style: { marginBottom: '16px' } }, '⚠️ Could not load events: ' + evLoadErr));

  /* the month */
  const gFrom = startOfWeek(mb.first), gTo = shiftDays(startOfWeek(mb.last), 6);
  const items = calItems(gFrom, gTo);
  const spentBy = new Map();
  if (ready) cache.entries.forEach(e => { if (e.type === 'expense' && e.date >= gFrom && e.date <= gTo && e.date <= t) { const v = inBase(e, b); if (Number.isFinite(v)) spentBy.set(e.date, (spentBy.get(e.date) || 0) + v); } });
  const grid = h('div', { class: 'cal-grid' }, WEEKDAYS.map(d => h('div', { class: 'heat-dow' }, d)));
  for (let d = gFrom; d <= gTo; d = shiftDays(d, 1)) {
    const day = d, its = items.get(day) || [], sp = spentBy.get(day);
    const late = day < t && its.some(i => i.k === 'mission' && !i.done);
    grid.appendChild(h('button', { type: 'button',
      class: 'cal-day' + (day.slice(0, 7) !== ym ? ' out' : '') + (day === t ? ' today' : '') + (day === calUi.day ? ' sel' : '') + (late ? ' late' : '') + (inTrip(day) ? ' trip' : '') + (day < t ? ' past' : ''),
      'aria-label': fmtDay(day) + (its.length ? ', ' + its.length + (its.length === 1 ? ' thing' : ' things') : '') + '. Add a mission for this day', 'aria-pressed': day === calUi.day,
      onclick: () => { calUi.day = day; calUi.focus = true; if (day.slice(0, 7) !== calUi.month) calUi.month = day.slice(0, 7); renderCalendar(); } },
      h('span', { class: 'cal-dnum' }, String(Number(day.slice(8)))),
      its.length ? h('span', { class: 'cal-dots', 'aria-hidden': 'true' }, its.slice(0, 4).map(i => h('i', { class: i.done ? 'done' : '', style: { background: i.color } }))) : null,
      its.length ? h('span', { class: 'cal-titles', 'aria-hidden': 'true' }, its.slice(0, 3).map(i => h('span', { class: 'cal-t' + (i.done ? ' done' : ''), style: { '--c': i.color } }, i.emo + ' ' + i.title)),
        its.length > 3 ? h('span', { class: 'cal-more' }, '+' + (its.length - 3) + ' more') : null) : null,
      sp ? h('span', { class: 'cal-spent', 'aria-hidden': 'true' }, money(sp, b, 0)) : null));
  }
  const monthPanel = h('div', { class: 'panel cal-panel' },
    h('div', { class: 'month-nav' },
      h('div', { class: 't' }, monthLabel(ym)),
      h('div', { class: 'btns' },
        ym !== t.slice(0, 7) || calUi.day !== t ? h('button', { class: 'btn btn-soft sm', onclick: () => { calUi.month = t.slice(0, 7); calUi.day = t; renderCalendar(); } }, 'Today') : null,
        h('button', { class: 'nav-btn', 'aria-label': 'Previous month', onclick: () => { calUi.month = addMonths(calUi.month, -1); renderCalendar(); } }, '‹'),
        h('button', { class: 'nav-btn', 'aria-label': 'Next month', onclick: () => { calUi.month = addMonths(calUi.month, 1); renderCalendar(); } }, '›'))),
    grid,
    h('div', { class: 'cal-legend' }, [['var(--accent)', 'Missions and events'], ['#F27BA8', 'Birthdays'], ['#F5A524', 'Deadlines'], ['var(--green)', 'Money in'], ['var(--red)', 'Money out'], ['#6AA6FF', 'Trips']]
      .map(([c, l]) => h('span', null, h('i', { style: { background: c } }), l))));

  /* the chosen day */
  const sel = calUi.day, selItems = calItems(sel, sel).get(sel) || [];
  const quick = h('input', { class: 'm-qa-input', id: 'calQuick', type: 'text', maxlength: 200, autocomplete: 'off', enterkeyhint: 'done',
    placeholder: 'Add a mission for ' + (sel === t ? 'today' : mDayTitle(sel)) + ', like “Email supervisor 3pm #uni”', 'aria-label': 'Add a mission for this day' });
  const addMission = async () => {
    const p = parseQuick(quick.value);
    if (!p.title) return shake(quick);
    const row = { area: 'personal', ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null && v !== '')), due_date: sel, id: uid() };
    quick.value = ''; calUi.focus = true;
    const made = await mInsert([row]);
    if (made) { toast('Mission added for ' + dayPhrase(sel), 'ok', { label: 'Undo', onclick: () => mDelete(row.id) }); if (ui.view === 'calendar') renderCalendar(); }
  };
  quick.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addMission(); } if (e.key === 'Escape') { quick.value = ''; quick.blur(); } });
  const spentSel = spentBy.get(sel);
  const dayPanel = h('div', { class: 'cal-side', id: 'calDay' },
    h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, mDayTitle(sel)), h('div', { class: 'section-note' }, fmtDate(sel)))),
    h('div', { class: 'm-qa cal-qa' },
      h('div', { class: 'm-qa-row' }, h('span', { class: 'emo m-qa-emo', 'aria-hidden': 'true' }, '🎯'), quick,
        h('div', { class: 'm-qa-btns' }, h('button', { class: 'btn btn-primary sm', type: 'button', onclick: addMission }, 'Add'))),
      h('div', { class: 'cal-adds' },
        Object.entries(EV_KINDS).map(([k, K]) => h('button', { type: 'button', class: 'pill', onclick: () => openEventSheet(null, { date: sel, kind: k }) }, h('span', { class: 'emo', 'aria-hidden': 'true' }, K.emo), K.name)),
        h('button', { type: 'button', class: 'pill', onclick: () => openMissionSheet(null, { due_date: sel }) }, h('span', { class: 'emo', 'aria-hidden': 'true' }, '🎯'), 'Mission with details'))),
    h('div', { class: 'list' }, selItems.length ? selItems.map(calRow) : empty('🗓️', sel < t ? 'Nothing was planned for this day.' : 'Nothing planned yet. Type above to add a mission.')),
    spentSel ? h('button', { type: 'button', class: 'cal-spent-line', onclick: () => { ui.day = sel; ui.month = sel.slice(0, 7); go('expenses'); } },
      h('span', null, 'Spent ', h('b', null, money(spentSel, b)), ' on this day'), h('span', null, 'See expenses ›')) : null);

  root.appendChild(h('div', { class: 'cal-layout' }, monthPanel, dayPanel));

  /* coming up: the next 45 days */
  const soon = calItems(shiftDays(t, 1), shiftDays(t, 45));
  const days = [...soon.keys()].sort().slice(0, 10);
  if (days.length) root.appendChild(section('Coming up', 'The next 45 days, from your missions, events and money dates.',
    h('div', { class: 'cal-soon' }, days.map(d => h('div', { class: 'cal-soon-day' },
      h('button', { type: 'button', class: 'cal-soon-date', onclick: () => { calUi.day = d; calUi.month = d.slice(0, 7); renderCalendar(); scrollTo({ top: 0, behavior: 'smooth' }); } },
        h('b', null, String(Number(d.slice(8)))), h('span', null, dateOf(d).toLocaleDateString('en-GB', { month: 'short' })), h('small', null, 'in ' + daysBetween(t, d) + 'd')),
      h('div', { class: 'list flat' }, soon.get(d).map(calRow)))))));

  if (calUi.focus) {
    calUi.focus = false;
    requestAnimationFrame(() => {
      if (matchMedia('(pointer: fine)').matches) $('calQuick')?.focus({ preventScroll: true });
      else { const el = $('calDay'); if (el && el.getBoundingClientRect().top > innerHeight * .6) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  }
}

/* ── add or edit an event ── */
function openEventSheet(existing, preset = {}) {
  const ev = existing ? { ...existing } : { kind: 'event', title: '', date: todayStr(), time: null, repeat: null, amount: null, currency: load('ledger.lastCur', 'GBP'), flow: 'out', notes: '', ...preset };
  if (!existing && ev.kind === 'birthday') ev.repeat = 'yearly';
  const title = h('input', { class: 'input m-title-input', type: 'text', maxlength: 200, value: ev.title || '', placeholder: EV_KINDS[ev.kind].hint, enterkeyhint: 'done' });
  const date = input({ type: 'date', value: ev.date });
  const time = input({ type: 'time', value: ev.time || '' });
  const amount = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Amount', autocomplete: 'off', value: ev.amount ? String(ev.amount) : '' });
  const notes = h('textarea', { class: 'textarea', maxlength: 2000, placeholder: 'Optional', value: ev.notes || '' });
  const kindBox = h('div', { class: 'pill-grid' }), repBox = h('div', { class: 'pill-grid' }), moneyBox = h('div'), timeWrap = field('Time (optional)', time);
  const paintKind = () => {
    clear(kindBox);
    Object.entries(EV_KINDS).forEach(([k, K]) => kindBox.appendChild(h('button', { type: 'button', class: 'pill' + (ev.kind === k ? ' on' : ''),
      onclick: () => { const was = ev.kind; ev.kind = k; if (k === 'birthday' && !ev.repeat) ev.repeat = 'yearly'; if (was === 'birthday' && k !== 'birthday' && ev.repeat === 'yearly' && !existing) ev.repeat = null; title.placeholder = K.hint; paintKind(); paintRep(); paintMoney(); } },
      h('span', { class: 'emo', 'aria-hidden': 'true' }, K.emo), K.name)));
    timeWrap.hidden = ev.kind === 'birthday';
  };
  const paintRep = () => { clear(repBox); [['', 'Once'], ...Object.entries(EV_REPEAT)].forEach(([v, l]) => repBox.appendChild(h('button', { type: 'button', class: 'pill' + ((ev.repeat || '') === v ? ' on' : ''), onclick: () => { ev.repeat = v || null; paintRep(); } }, l))); };
  const paintMoney = () => {
    clear(moneyBox);
    if (ev.kind !== 'money') return;
    const curs = EXP_CURS;
    if (!curs.includes(ev.currency)) ev.currency = 'GBP';
    append(moneyBox, [
      h('div', { class: 'field' }, seg([['out', 'Money out', 'out'], ['in', 'Money in', 'in']], ev.flow || 'out', v => { ev.flow = v; }, { full: true })),
      h('div', { class: 'amount-wrap' }, amount, curPicker(curs, ev.currency, v => { ev.currency = v; })),
      h('div', { class: 'hint box', style: { marginTop: '10px' } }, 'A reminder on your calendar. It does not change your balances or Runway.')]);
  };
  paintKind(); paintRep(); paintMoney();
  const saveBtn = h('button', { class: 'btn btn-primary' }, existing ? 'Save changes' : 'Add to calendar');
  saveBtn.addEventListener('click', async () => {
    const tt = title.value.trim();
    if (!tt) return shake(title);
    if (!date.value) return shake(date);
    const a = parseAmount(amount.value);
    if (ev.kind === 'money' && !(a > 0)) return shake(amount);
    const row = { ...(existing ? { id: existing.id, created_at: existing.created_at } : {}), title: tt, kind: ev.kind, date: date.value, time: ev.kind === 'birthday' ? null : (time.value || null),
      repeat: ev.repeat || null, amount: ev.kind === 'money' ? a : null, currency: ev.kind === 'money' ? ev.currency : null, flow: ev.kind === 'money' ? (ev.flow || 'out') : null, notes: notes.value.trim() || null };
    saveBtn.disabled = true;
    const ok = await evSave(row);
    saveBtn.disabled = false;
    if (!ok) return;
    closeSheet();
    calUi.day = row.date; calUi.month = row.date.slice(0, 7);
    toast((existing ? 'Saved' : 'Added') + ', ' + dayPhrase(row.date) + (row.repeat ? ', ' + EV_REPEAT[row.repeat].toLowerCase() : ''));
  });
  const del = existing ? h('button', { type: 'button', class: 'btn btn-ghost danger', onclick: async () => { if (!confirm('Delete ' + existing.title + '?')) return; closeSheet(); if (await evDelete(existing.id)) toast('Deleted'); } }, 'Delete') : null;
  openSheet(existing ? 'Edit ' + EV_KINDS[ev.kind].name.toLowerCase() : 'Add to calendar', h('div', null,
    h('div', { class: 'field' }, kindBox),
    field('What is it?', title),
    h('div', { class: 'ev-dt' }, field('Date', date), timeWrap),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Repeats'), repBox),
    moneyBox,
    field('Notes', notes)),
    { onOpen: () => { if (!existing) title.focus(); }, footer: h('div', { class: 'foot-row' }, del, saveBtn) });
}
function openEventSetupSheet() {
  openSheet('Sync your calendar', h('div', null,
    h('ol', { class: 'm-steps-howto' }, h('li', null, 'Open your project on supabase.com.'), h('li', null, 'Go to SQL Editor and click New query.'), h('li', null, 'Paste the text below and press Run.')),
    h('pre', { class: 'm-sql' }, EVENTS_SQL),
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'This adds one new table for your events. Nothing you saved is changed. Only you can see your events.')),
    { footer: h('div', { class: 'foot-row' },
      h('button', { class: 'btn btn-ghost', onclick: () => copyText(EVENTS_SQL) }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async () => { closeSheet(); await loadEvents(); renderAll(); toast(evStore === 'db' ? 'Synced. Your calendar is on your account now' : 'Not there yet. Run the SQL, then try again', evStore === 'db' ? 'ok' : 'error'); } }, 'I ran it')) });
}
