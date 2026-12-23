/* Trips page. */
import { PRIMARY, db } from '../core/config.js';
import { cache, ui, user } from '../core/state.js';
import { clear, h, shake } from '../core/dom.js';
import { money, num, parseAmount } from '../core/format.js';
import { dateOf, dayTitle, daysBetween, fmtDate, fmtDay, shiftDays, todayStr } from '../core/dates.js';
import { load, save } from '../core/storage.js';
import { base, conv, ratesReady } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { catBars, columnChart, countEl } from '../ui/charts.js';
import { curPicker, currencyBar, empty, field, fieldSeq, input, pageHead, section, setFieldSeq, stat } from '../ui/components.js';
import { beginView, paintPrimary, showView } from '../core/nav.js';
import { renderAll } from '../core/data.js';
import { categoryRows, entryRow } from './expenses.js';
import { inBase } from '../features/runway.js';
import { uid } from './pass.js';
import { openEntrySheet } from '../features/entry-sheet.js';

/* ══════════════════════════ TRIPS ══════════════════════════ */
/* A trip has a name, dates and an optional budget. Expenses in the Trip category belong to one.
   Bookings made before you leave count as "before the trip". Saved in the Supabase "trips"
   table; until that exists, trips are kept in this browser and linked by date. */
export const TRIP_SUBS = ['Hotel / Hostel', 'Transport', 'Restaurant', 'Food Order', 'Market', 'Coffee & Snacks', 'Cigarettes', 'Shopping', 'Gifts & Souvenirs',
  'Tickets & Tours', 'Entertainment', 'Health', 'SIM & Internet', 'Visa & Insurance', 'Other'];
export const TRIP_TRANSPORT = ['Taxi', 'Bus', 'Subway', 'Train', 'Airplane', 'Ferry', 'Car Rental'];
const TRIP_EMOJIS = ['✈️', '🏖️', '🏔️', '🏙️', '🕌', '🏰', '🚗', '🎒', '🎄', '⚽'];
export const TRIP_CURS = ['GBP', 'AZN', 'USD', 'EUR', 'TRY'];
const TRIPS_SQL = `-- FD Finance: trips. Run this once in Supabase, SQL Editor, New query.
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  emoji text,
  start_date date not null,
  end_date date not null,
  budget numeric,
  currency text not null default 'GBP',
  notes text,
  created_at timestamptz not null default now()
);
alter table public.trips enable row level security;
drop policy if exists "trips are yours" on public.trips;
create policy "trips are yours" on public.trips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- lets each expense say which trip it belongs to
alter table public.entries add column if not exists trip_id uuid references public.trips (id) on delete set null;`;

export let tripStore = 'db', tripErr = null;
const tripMissing = e => ['PGRST205', '42P01', 'PGRST106'].includes(e?.code) || /trips/i.test(e?.message || '') && /(could not find|does not exist|schema cache)/i.test(e?.message || '');
const localTrips = () => load('ledger.trips', []);
export async function loadTrips() {
  let res;
  try { res = await db.from('trips').select('*').order('start_date'); }
  catch (e) { res = { error: { message: e?.message || 'network error' } }; }
  if (res.error) {
    if (tripMissing(res.error)) { tripStore = 'local'; tripErr = null; cache.trips = localTrips(); }
    else { tripErr = res.error.message; if (tripStore === 'local') cache.trips = localTrips(); }
    return;
  }
  tripStore = 'db'; tripErr = null;
  cache.trips = res.data || [];
}
async function saveTrip(row, existing) {
  if (tripStore === 'local') {
    if (existing) Object.assign(cache.trips.find(t => t.id === existing.id), row);
    else cache.trips.push({ ...row, id: uid(), created_at: new Date().toISOString() });
    save('ledger.trips', cache.trips); return true;
  }
  const res = existing ? await db.from('trips').update(row).eq('id', existing.id) : await db.from('trips').insert([{ ...row, id: uid(), user_id: user.id }]);
  if (res.error) { toast('Could not save the trip: ' + res.error.message, 'error'); return false; }
  await loadTrips(); return true;
}
async function deleteTrip(t) {
  const n = tripRows(t).length;
  if (!confirm('Delete the trip "' + t.name + '"?' + (n ? ' Its ' + n + (n === 1 ? ' expense stays' : ' expenses stay') + ' in your ledger as Trip spending.' : ''))) return;
  if (tripStore === 'local') { cache.trips = cache.trips.filter(x => x.id !== t.id); save('ledger.trips', cache.trips); }
  else {
    const { error } = await db.from('trips').delete().eq('id', t.id);
    if (error) return toast('Could not delete: ' + error.message, 'error');
    cache.trips = cache.trips.filter(x => x.id !== t.id);
    cache.entries.forEach(e => { if (e.trip_id === t.id) e.trip_id = null; });
  }
  ui.tripId = null; toast('Trip deleted'); renderAll();
}
async function moveLocalTripsUp(btn) {
  const rows = localTrips(); if (!rows.length) return;
  btn.disabled = true; btn.textContent = 'Moving…';
  const { error } = await db.from('trips').insert(rows.map(({ id, name, emoji, start_date, end_date, budget, currency, notes }) => ({ id, name, emoji, start_date, end_date, budget, currency, notes, user_id: user.id })));
  if (error) { btn.disabled = false; btn.textContent = 'Try again'; return toast('Could not move them: ' + error.message, 'error'); }
  save('ledger.trips', []); toast('Moved ' + rows.length + (rows.length === 1 ? ' trip' : ' trips') + ' to your account');
  await loadTrips(); renderAll();
}

/* ── which trip an expense belongs to ── */
export const tripById = id => cache.trips.find(t => t.id === id) || null;
export function tripForDate(d) {
  const ts = [...cache.trips].sort((a, b) => a.start_date.localeCompare(b.start_date));
  return ts.find(t => d >= t.start_date && d <= t.end_date)                              // during it
    || ts.find(t => t.start_date > d && daysBetween(d, t.start_date) <= 180) || null;   // booked before it
}
export function tripOf(e) {
  if (e.category !== 'Trip') return null;
  if (e.trip_id) return tripById(e.trip_id);
  return tripForDate(e.date);
}
const tripRows = t => cache.entries.filter(e => e.type === 'expense' && tripOf(e)?.id === t.id);
export const tripDays = t => daysBetween(t.start_date, t.end_date) + 1;
export function tripState(t, today = todayStr()) {
  if (today < t.start_date) return { k: 'soon', days: daysBetween(today, t.start_date) };
  if (today > t.end_date) return { k: 'past' };
  return { k: 'now', day: daysBetween(t.start_date, today) + 1, left: daysBetween(today, t.end_date) + 1 };
}
export const activeTrip = () => cache.trips.find(t => tripState(t).k === 'now') || null;
export const nextTrip = () => [...cache.trips].filter(t => tripState(t).k === 'soon').sort((a, b) => a.start_date.localeCompare(b.start_date))[0] || null;
export function tripStateText(t) {
  const s = tripState(t);
  if (s.k === 'now') return 'Day ' + s.day + ' of ' + tripDays(t);
  if (s.k === 'soon') return s.days === 1 ? 'Starts tomorrow' : 'In ' + s.days + ' days';
  return 'Finished';
}
export const tripDates = t => {
  const a = dateOf(t.start_date), b = dateOf(t.end_date), y = a.getFullYear() === b.getFullYear();
  return a.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(y ? {} : { year: 'numeric' }) }) + ' to ' + b.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
/* a trip's group: Taxi belongs to Transport */
export const tripGroup = sub => TRIP_TRANSPORT.includes(sub) ? 'Transport' : (sub || 'Other');
export function tripLabel(e) {
  const t = tripOf(e), g = tripGroup(e.subcategory);
  const kind = e.subcategory && g !== e.subcategory ? g + ', ' + e.subcategory : (e.subcategory || 'Trip');
  return (t ? (t.emoji || '🧳') + ' ' + t.name + ', ' : 'Trip, ') + kind;
}
/* total in one currency, or by currency when it cannot be converted */
function tripMoney(rows, b) {
  const ok = c => Number.isFinite(conv(1, c, b));
  let total = 0; const left = {};
  rows.forEach(e => { const c = e.currency || 'GBP'; if (ratesReady() && ok(c)) total += conv(e.amount, c, b); else left[c] = (left[c] || 0) + num(e.amount); });
  return { total, left };
}
const leftText = left => Object.entries(left).map(([c, v]) => money(v, c)).join(' + ');
export function tripSums(t) {
  const b = ratesReady() ? base() : (t.currency || 'GBP');
  const rows = tripRows(t);
  const before = rows.filter(e => e.date < t.start_date), during = rows.filter(e => e.date >= t.start_date);
  const all = tripMoney(rows, b), pre = tripMoney(before, b), dur = tripMoney(during, b);
  const budget = num(t.budget) > 0 ? conv(t.budget, t.currency || 'GBP', b) : null;
  return { b, rows, before, during, total: all.total, left: all.left, pre: pre.total, dur: dur.total, budget: Number.isFinite(budget) ? budget : null };
}

/* ── the card on the Expenses page ── */
export function tripBanner() {
  const t = activeTrip() || nextTrip();
  if (!t) return null;
  const s = tripState(t), sum = tripSums(t);
  if (s.k === 'soon' && s.days > 60 && !sum.rows.length) return null;
  const pct = sum.budget ? Math.min(100, sum.total / sum.budget * 100) : null;
  let line;
  if (s.k === 'now') {
    const perDay = sum.dur / s.day;
    line = money(sum.total, sum.b) + ' spent' + (sum.dur ? ', ' + money(perDay, sum.b) + ' a day' : '');
    if (sum.budget) {
      const rest = sum.budget - sum.total;
      line += rest >= 0 ? '. You can spend ' + money(rest / s.left, sum.b) + ' a day for the rest' : '. ' + money(-rest, sum.b) + ' over budget';
    }
  } else line = sum.total ? money(sum.total, sum.b) + ' spent so far on bookings' : 'Nothing booked yet';
  return h('div', { class: 'trip-banner' + (s.k === 'now' ? ' live' : '') },
    h('button', { class: 'trip-banner-main', onclick: () => openTrip(t.id) },
      h('span', { class: 'trip-emo emo', 'aria-hidden': 'true' }, t.emoji || '🧳'),
      h('span', { class: 'trip-banner-text' },
        h('span', { class: 'trip-banner-top' }, h('b', null, t.name), h('span', { class: 'chip ' + (s.k === 'now' ? 'accent' : 'neutral') + ' sm' }, tripStateText(t))),
        h('span', { class: 'trip-banner-line' }, line, Object.keys(sum.left).length ? ' + ' + leftText(sum.left) : ''),
        pct !== null ? h('span', { class: 'trip-bar' + (sum.total > sum.budget ? ' over' : '') }, h('i', { style: { width: pct + '%' } })) : null)),
    h('button', { class: 'btn btn-primary sm', onclick: () => openEntrySheet({ cat: 'Trip', trip: t.id }) }, '+ Trip expense'));
}
/* a small list in the side column of Expenses */
export function tripsPanel() {
  const list = [...cache.trips].sort((a, b) => tripOrder(a) - tripOrder(b) || a.start_date.localeCompare(b.start_date)).slice(0, 3);
  return h('div', { class: 'panel' },
    h('div', { class: 'month-nav' }, h('div', { class: 't' }, '🧳 Trips'),
      h('button', { class: 'btn btn-ghost sm', onclick: () => cache.trips.length ? openTrip(null) : openTripSheet() }, cache.trips.length ? 'See all' : '+ New trip')),
    list.length ? h('div', { class: 'trip-mini-list' }, list.map(t => {
      const sum = tripSums(t);
      return h('button', { class: 'trip-mini', onclick: () => openTrip(t.id) },
        h('span', { class: 'emo', 'aria-hidden': 'true' }, t.emoji || '🧳'),
        h('span', { class: 'trip-mini-name' }, t.name, h('small', null, tripStateText(t))),
        h('span', { class: 'trip-mini-val' }, money(sum.total, sum.b)));
    })) : h('div', { class: 'hint' }, 'Plan a trip and see what it costs, before you go and while you are there.'));
}
export const tripOrder = t => ({ now: 0, soon: 1, past: 2 })[tripState(t).k];
export function openTrip(id = null) {
  ui.tripId = id; renderTrips(); paintPrimary();
  if (ui.view !== 'trips') showView('trips'); else window.scrollTo({ top: 0 });
}

/* ── the Trips page ── */
export function renderTrips() {
  const root = beginView('trips');
  const t = ui.tripId ? tripById(ui.tripId) : null;
  if (ui.tripId && !t) ui.tripId = null;
  root.appendChild(h('button', { class: 'back-link', onclick: () => t ? openTrip(null) : showView('expenses') }, '‹ ' + (t ? 'All trips' : 'Expenses')));
  if (t) return tripDetail(root, t);

  root.appendChild(pageHead('trips', { label: 'New trip', onclick: () => openTripSheet() }));
  root.appendChild(currencyBar());
  if (tripStore === 'local') root.appendChild(h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '💾'),
    h('div', null,
      h('div', { class: 'callout-title' }, 'Trips are saved on this device for now'),
      h('p', null, 'Everything works, and trip expenses are matched to a trip by their date. Run the setup once in Supabase to sync trips to your phone and laptop, and to pick the trip for each expense yourself.'),
      h('div', { class: 'filter-line', style: { marginTop: '10px' } },
        h('button', { class: 'btn btn-primary sm', onclick: openTripSetupSheet }, 'Set up sync'),
        h('button', { class: 'btn btn-ghost sm', onclick: () => copyText(TRIPS_SQL) }, 'Copy SQL')))));
  else if (localTrips().length) root.appendChild(h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '☁️'),
    h('div', null, h('div', { class: 'callout-title' }, localTrips().length + ' trips are still only on this device'),
      h('button', { class: 'btn btn-primary sm', style: { marginTop: '10px' }, onclick: e => moveLocalTripsUp(e.currentTarget) }, 'Move them up'))));
  if (tripErr) root.appendChild(h('div', { class: 'hint box', style: { marginBottom: '16px' } }, '⚠️ Could not load trips: ' + tripErr));

  if (!cache.trips.length) {
    root.appendChild(h('div', { class: 'list' }, empty('🧳', 'No trips yet. Add one with its dates, and every Trip expense is counted for it, from the first booking to the last taxi home.', { label: '+ Plan a trip', onclick: () => openTripSheet() })));
  } else {
    const groups = [['now', 'On a trip now'], ['soon', 'Coming up'], ['past', 'Past trips']];
    groups.forEach(([k, title]) => {
      const list = cache.trips.filter(t => tripState(t).k === k).sort((a, b) => k === 'past' ? b.start_date.localeCompare(a.start_date) : a.start_date.localeCompare(b.start_date));
      if (list.length) root.appendChild(section(title, null, h('div', { class: 'trip-grid' }, list.map(tripCard))));
    });
  }
  /* trip expenses not matched to any trip */
  const loose = cache.entries.filter(e => e.type === 'expense' && e.category === 'Trip' && !tripOf(e));
  if (loose.length) {
    const b = ratesReady() ? base() : 'GBP', m = tripMoney(loose, b);
    root.appendChild(section('Not linked to a trip', money(m.total, b) + (Object.keys(m.left).length ? ' + ' + leftText(m.left) : '') + ', ' + loose.length + (loose.length === 1 ? ' expense' : ' expenses'),
      h('div', { class: 'list' }, loose.slice(0, 20).map(e => entryRow(e)))));
  }
}
function tripCard(t) {
  const s = tripState(t), sum = tripSums(t);
  const pct = sum.budget ? Math.min(100, sum.total / sum.budget * 100) : null;
  return h('button', { class: 'trip-card' + (s.k === 'now' ? ' live' : ''), onclick: () => openTrip(t.id) },
    h('div', { class: 'trip-card-top' },
      h('span', { class: 'trip-emo emo', 'aria-hidden': 'true' }, t.emoji || '🧳'),
      h('span', { class: 'chip sm ' + (s.k === 'now' ? 'accent' : 'neutral') }, tripStateText(t))),
    h('div', { class: 'trip-card-name' }, t.name),
    h('div', { class: 'trip-card-dates' }, tripDates(t) + ', ' + tripDays(t) + (tripDays(t) === 1 ? ' day' : ' days')),
    h('div', { class: 'trip-card-val' }, money(sum.total, sum.b), Object.keys(sum.left).length ? h('small', null, ' + ' + leftText(sum.left)) : null),
    pct !== null ? h('div', { class: 'trip-bar' + (sum.total > sum.budget ? ' over' : '') }, h('i', { style: { width: pct + '%' } })) : null,
    h('div', { class: 'trip-card-note' }, sum.budget ? (sum.total <= sum.budget ? money(sum.budget - sum.total, sum.b) + ' left of ' + money(sum.budget, sum.b) : money(sum.total - sum.budget, sum.b) + ' over budget') : sum.rows.length + (sum.rows.length === 1 ? ' expense' : ' expenses')));
}
function tripDetail(root, t) {
  const s = tripState(t), sum = tripSums(t), b = sum.b, days = tripDays(t);
  PRIMARY.trips = { label: 'Trip expense', onclick: () => openEntrySheet({ cat: 'Trip', trip: t.id }) };
  root.appendChild(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, t.emoji || '🧳'), t.name),
    h('div', { class: 'page-actions' },
      h('button', { class: 'btn btn-ghost sm', onclick: () => openTripSheet(t) }, '✏️ Edit'),
      h('button', { class: 'btn btn-primary page-action', onclick: () => openEntrySheet({ cat: 'Trip', trip: t.id }) }, h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'), 'Trip expense'))));
  root.appendChild(h('div', { class: 'trip-sub' }, h('span', { class: 'chip ' + (s.k === 'now' ? 'accent' : 'neutral') }, tripStateText(t)), h('span', null, tripDates(t) + ', ' + days + (days === 1 ? ' day' : ' days'))));
  root.appendChild(currencyBar());

  /* the big number and the budget */
  const over = sum.budget !== null && sum.total > sum.budget;
  root.appendChild(h('div', { class: 'hero' },
    h('div', { class: 'hero-label' }, 'Spent on this trip'),
    h('div', { class: 'hero-nums' }, sum.total || !Object.keys(sum.left).length ? countEl(sum.total, v => money(v, b)) : null,
      Object.keys(sum.left).map(c => h('span', { class: 'hero-num' }, money(sum.left[c], c)))),
    h('div', { class: 'hero-sub' },
      sum.budget !== null ? h('span', { class: 'chip ' + (over ? 'bad' : 'good') }, over ? money(sum.total - sum.budget, b) + ' over budget' : money(sum.budget - sum.total, b) + ' left of ' + money(sum.budget, b)) : null,
      h('span', null, sum.rows.length + (sum.rows.length === 1 ? ' expense' : ' expenses')))));
  if (sum.budget !== null) root.appendChild(h('div', { class: 'trip-bar big' + (over ? ' over' : '') }, h('i', { style: { width: Math.min(100, sum.total / sum.budget * 100) + '%' } })));

  /* the numbers that help while you are there */
  const daysSoFar = s.k === 'now' ? s.day : s.k === 'past' ? days : 0;
  const perDay = daysSoFar ? sum.dur / daysSoFar : 0;
  let allow = null;
  if (sum.budget !== null && s.k !== 'past') {
    const left = sum.budget - sum.total, dLeft = s.k === 'now' ? s.left : days;
    allow = stat(s.k === 'now' ? 'You can spend a day' : 'Daily budget', h('span', { class: left < 0 ? 'neg' : '' }, money(Math.max(0, left) / dLeft, b)), left < 0 ? 'already over budget' : 'for the ' + dLeft + (dLeft === 1 ? ' day left' : ' days left'));
  }
  root.appendChild(h('div', { class: 'stats four' },
    stat('Before the trip', money(sum.pre, b), sum.before.length ? sum.before.length + (sum.before.length === 1 ? ' booking' : ' bookings') : 'nothing booked ahead'),
    stat('During the trip', money(sum.dur, b), s.k === 'soon' ? 'starts ' + fmtDay(t.start_date) : sum.during.length + (sum.during.length === 1 ? ' expense' : ' expenses')),
    stat('Average a day', daysSoFar ? money(perDay, b) : '—', daysSoFar ? 'over ' + daysSoFar + (daysSoFar === 1 ? ' day' : ' days') + ', bookings not counted' : 'once the trip starts'),
    allow || stat('Days', String(days), s.k === 'past' ? 'finished ' + fmtDate(t.end_date) : s.k === 'now' ? s.left + ' left' : 'starts in ' + s.days)));

  /* day by day while there, with the daily budget as the line */
  if (sum.during.length) {
    const byD = new Map();
    sum.during.forEach(e => { const v = inBase(e, b); if (Number.isFinite(v)) byD.set(e.date, (byD.get(e.date) || 0) + v); });
    const lastDay = [...byD.keys()].sort().pop();
    const stop = lastDay > t.end_date ? lastDay : t.end_date;
    const items = [];
    for (let d = t.start_date, i = 1; d <= stop; d = shiftDays(d, 1), i++) items.push({ label: d <= t.end_date ? String(i) : '+', title: (d <= t.end_date ? 'Day ' + i + ', ' : 'After, ') + fmtDay(d), value: byD.get(d) || 0, highlight: d === todayStr() });
    const budgetDay = sum.budget !== null ? Math.max(0, sum.budget - sum.pre) / days : null;
    root.appendChild(section('Day by day', budgetDay !== null ? 'The line is your budget per day once bookings are paid: ' + money(budgetDay, b) + '.' : 'Bookings made before the trip are not in this chart.',
      h('div', { class: 'panel' }, columnChart({ items, cur: b, avg: budgetDay, avgLabel: 'budget a day', label: 'Trip spending by day' }))));
  }
  /* against your other trips */
  const others = cache.trips.filter(x => x.id !== t.id && tripSums(x).during.length);
  if (others.length && sum.during.length && daysSoFar) {
    const avgOther = others.reduce((a, x) => { const sx = tripSums(x), st = tripState(x); return a + sx.dur / (st.k === 'now' ? st.day : tripDays(x)); }, 0) / others.length;
    const diff = perDay - avgOther;
    root.appendChild(h('div', { class: 'callout trip-compare' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, diff > 0 ? '📈' : '📉'),
      h('div', null, h('div', { class: 'callout-title' }, 'A day here costs ' + money(Math.abs(diff), b) + (diff > 0 ? ' more' : ' less') + ' than on your other trips'),
        h('p', null, money(perDay, b) + ' a day on this trip, ' + money(avgOther, b) + ' a day on average across ' + others.length + (others.length === 1 ? ' other trip' : ' other trips') + '. Bookings made before are not counted.'))));
  }

  const left = h('div');
  if (!sum.rows.length) left.appendChild(h('div', { class: 'list' }, empty('🧾', 'Nothing spent on this trip yet. Flights and hotels you book before you go count too.', { label: '+ Add a trip expense', onclick: () => openEntrySheet({ cat: 'Trip', trip: t.id }) })));
  else {
    /* day by day, newest first */
    const list = h('div', { class: 'list' });
    const byDay = new Map();
    [...sum.rows].sort((x, y) => (y.date + (y.created_at || '')).localeCompare(x.date + (x.created_at || ''))).forEach(e => { const k = e.date < t.start_date ? 'before' : e.date; if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(e); });
    byDay.forEach((rows, k) => {
      const m = tripMoney(rows, b);
      const title = k === 'before' ? '🎫 Before the trip' : k > t.end_date ? dayTitle(k) + ', after' : 'Day ' + (daysBetween(t.start_date, k) + 1) + ', ' + dayTitle(k);
      list.appendChild(h('div', { class: 'group-head' }, h('span', null, title), h('span', { class: 'gtot' }, money(m.total, b) + (Object.keys(m.left).length ? ' + ' + leftText(m.left) : ''))));
      rows.forEach(e => list.appendChild(entryRow(e)));
    });
    left.appendChild(section('Every expense', null, list));
  }
  /* where the money went */
  const groupRows = sum.rows.map(e => ({ ...e, category: tripGroup(e.subcategory), subcategory: TRIP_TRANSPORT.includes(e.subcategory) ? e.subcategory : null }));
  const ok = c => ratesReady() && Number.isFinite(conv(1, c, b));
  const right = h('div', { class: 'stack-tight' },
    h('div', { class: 'panel' }, h('div', { class: 'month-nav' }, h('div', { class: 't' }, 'Where it went')),
      catBars(categoryRows(groupRows, e => ok(e.currency || 'GBP') ? conv(e.amount, e.currency || 'GBP', b) : NaN), b, { max: 9, emptyText: 'Nothing spent yet.' })),
    t.notes ? h('div', { class: 'panel' }, h('div', { class: 'month-nav' }, h('div', { class: 't' }, '📝 Notes')), h('p', { class: 'trip-notes' }, t.notes)) : null,
    h('button', { class: 'btn btn-ghost sm trip-del', onclick: () => deleteTrip(t) }, '🗑 Delete trip'));
  root.appendChild(h('div', { class: 'grid-2' }, left, right));
}

/* ── add or edit a trip ── */
export function openTripSheet(existing = null, { after = null } = {}) {
  const t = existing ? { ...existing } : { name: '', emoji: '✈️', start_date: shiftDays(todayStr(), 14), end_date: shiftDays(todayStr(), 20), budget: '', currency: ratesReady() ? base() : 'GBP', notes: '' };
  const name = input({ type: 'text', maxlength: 80, value: t.name, placeholder: 'Istanbul with friends', enterkeyhint: 'next' });
  const start = input({ type: 'date', value: t.start_date }), end = input({ type: 'date', value: t.end_date });
  const budget = input({ type: 'text', inputmode: 'decimal', value: t.budget ? String(num(t.budget)) : '', placeholder: 'Optional' });
  const notes = h('textarea', { class: 'textarea', maxlength: 2000, value: t.notes || '', placeholder: 'Flight numbers, hotel address, plans' });
  const len = h('div', { class: 'hint' });
  const paintLen = () => { const d = start.value && end.value ? daysBetween(start.value, end.value) + 1 : 0; len.textContent = d > 0 ? d + (d === 1 ? ' day' : ' days') : 'The end date must be after the start'; len.classList.toggle('bad-text', !(d > 0)); };
  start.addEventListener('change', () => { if (end.value && end.value < start.value) end.value = start.value; paintLen(); });
  end.addEventListener('change', paintLen); paintLen();
  const emo = h('div', { class: 'pill-grid' });
  const paintEmo = () => { clear(emo); TRIP_EMOJIS.forEach(x => emo.appendChild(h('button', { type: 'button', class: 'pill emo-pill' + (t.emoji === x ? ' on' : ''), 'aria-label': 'Icon ' + x, onclick: () => { t.emoji = x; paintEmo(); } }, h('span', { class: 'emo' }, x)))); };
  paintEmo();
  const btn = h('button', { class: 'btn btn-primary block' }, existing ? 'Save trip' : 'Add trip');
  btn.addEventListener('click', async () => {
    const nm = name.value.trim();
    if (!nm) return shake(name);
    if (!start.value || !end.value || end.value < start.value) return shake(end);
    const bud = parseAmount(budget.value);
    const row = { name: nm, emoji: t.emoji, start_date: start.value, end_date: end.value, budget: bud > 0 ? bud : null, currency: t.currency, notes: notes.value.trim() || null };
    btn.disabled = true;
    const ok = await saveTrip(row, existing);
    btn.disabled = false;
    if (!ok) return;
    closeSheet(); toast(existing ? 'Trip saved' : 'Trip added. Trip expenses now count for it');
    const made = existing ? tripById(existing.id) : [...cache.trips].reverse().find(x => x.name === nm && x.start_date === row.start_date);
    if (after && made) return after(made.id);
    renderAll();
    if (made) openTrip(made.id);
  });
  openSheet(existing ? 'Edit trip' : 'New trip', h('div', null,
    field('Where are you going?', name),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Icon'), emo),
    h('div', { class: 'field-row' }, field('From', start), field('To', end)), len,
    h('div', { class: 'field', style: { marginTop: '14px' } }, h('label', { for: budget.id || (budget.id = 'f' + (setFieldSeq(fieldSeq + 1))) }, 'Budget for the whole trip'),
      h('div', { class: 'amount-wrap slim' }, budget, curPicker(TRIP_CURS, t.currency, v => { t.currency = v; }))),
    h('div', { class: 'hint', style: { marginTop: '-6px', marginBottom: '14px' } }, 'Include flights and hotel if you want the budget to cover them.'),
    field('Notes', notes)),
    { onOpen: () => name.focus(), footer: btn });
}
function openTripSetupSheet() {
  openSheet('Sync trips', h('div', null,
    h('ol', { class: 'm-steps-howto' },
      h('li', null, 'Open your project on supabase.com.'),
      h('li', null, 'Go to SQL Editor and click New query.'),
      h('li', null, 'Paste the text below and press Run.'),
      h('li', null, 'Come back here and tap Check again.')),
    h('pre', { class: 'm-sql' }, TRIPS_SQL),
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'This makes one new table called trips, and adds one empty column called trip_id to your expenses. Nothing you saved is changed. Only your account can see your trips.')),
    { footer: h('div', { class: 'foot-row' },
      h('button', { class: 'btn btn-ghost', onclick: () => copyText(TRIPS_SQL) }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async e => {
        e.currentTarget.disabled = true; await loadTrips(); closeSheet();
        toast(tripStore === 'db' ? 'Trip sync is on' : 'Still no trips table. Run the SQL, then try again', tripStore === 'db' ? 'ok' : 'error');
        renderAll();
      } }, 'Check again')) });
}
export function copyText(txt) {
  const done = () => toast('SQL copied. Paste it in Supabase, SQL Editor');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(done, () => toast('Could not copy. Select the text and copy it', 'error'));
  else toast('Could not copy. Select the text and copy it', 'error');
}
