/* The dates Analysis looks at. */
import { cache, range, setRange } from '../core/state.js';
import {
  addMonths, dateOf, daysBetween, fmtDate, fmtDay, monthBounds, monthLabel, monthShort, shiftDays, startOfWeek,
  todayStr
} from '../core/dates.js';
import { save } from '../core/storage.js';
import { anDay, setAnDay, setAnLimit } from './filters.js';
import { renderAnalysis } from '../pages/analysis.js';

/* ══════════════════════════ ANALYSIS ══════════════════════════ */
/* A dashboard you can click through: pick a period, filter by category or subcategory,
   click a category to zoom into it, click a bar to zoom into that time, click a day to see it. */
export const RANGE_KINDS = [['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['roll', 'Last days'], ['all', 'All time'], ['custom', 'Custom']];
export const ROLL_DAYS = [7, 14, 30, 90, 180, 365];
function normRange(r) {
  r = { kind: 'month', anchor: null, days: 30, from: null, to: null, ...(r || {}) };
  const old = { last7: 7, last30: 30, last90: 90 }[r.kind];
  if (old) { r.kind = 'roll'; r.days = old; }
  if (r.kind === 'lastmonth') { r.kind = 'month'; r.anchor = addMonths(todayStr().slice(0, 7), -1) + '-15'; }
  if (!RANGE_KINDS.some(([k]) => k === r.kind)) r.kind = 'month';
  return r;
}
setRange(normRange(range));
export function saveRange() { save('ledger.range', range); setAnDay(null); setAnLimit(30); renderAnalysis(); }
export const shortDate = (s, withYear) => dateOf(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
export function currentRange() {
  const t = todayStr(), a = range.anchor && range.anchor <= t ? range.anchor : t;
  switch (range.kind) {
    case 'week': {
      const f = startOfWeek(a), cur = f === startOfWeek(t);
      return { from: f, to: shiftDays(f, 6), label: cur ? 'This week' : shortDate(f) + ' to ' + shortDate(shiftDays(f, 6), true), current: cur };
    }
    case 'year': { const y = a.slice(0, 4); return { from: y + '-01-01', to: y + '-12-31', label: y, current: y === t.slice(0, 4) }; }
    case 'roll': { const n = range.days || 30; return { from: shiftDays(t, -(n - 1)), to: t, label: 'Last ' + n + ' days', current: true }; }
    case 'all': { const ds = cache.entries.map(e => e.date).sort(); return { from: ds[0] || t, to: t, label: 'All time', current: true }; }
    case 'custom': {
      let f = range.from || shiftDays(t, -29), to = range.to || t;
      if (f > to) [f, to] = [to, f];
      return { from: f, to, label: shortDate(f, f.slice(0, 4) !== to.slice(0, 4)) + ' to ' + shortDate(to, true), current: to >= t };
    }
    default: { const ym = a.slice(0, 7), m = monthBounds(ym); return { from: m.first, to: m.last, label: monthLabel(ym), current: ym === t.slice(0, 7) }; }
  }
}
export function stepRange(dir) {
  const t = todayStr(), a = range.anchor && range.anchor <= t ? range.anchor : t;
  if (range.kind === 'week') range.anchor = shiftDays(a, 7 * dir);
  else if (range.kind === 'month') range.anchor = addMonths(a.slice(0, 7), dir) + '-15';
  else if (range.kind === 'year') range.anchor = (Number(a.slice(0, 4)) + dir) + '-06-15';
  if (range.anchor && range.anchor >= t) range.anchor = null;    // back to the current period
  saveRange();
}
export function zoomTo(kind, day) { range.kind = kind; range.anchor = day >= todayStr() ? null : day; saveRange(); }
export function periodPhrase(r, verb = 'Spent') {
  switch (range.kind) {
    case 'week': return verb + (r.current ? ' this week' : ' that week');
    case 'roll': return verb + ' in the last ' + (range.days || 30) + ' days';
    case 'all': return verb + ' in total';
    case 'custom': return verb + ' in this period';
    default: return verb + ' in ' + r.label;
  }
}
export function effTo(r) {
  const t = todayStr();
  if (r.to <= t) return r.to;
  /* things you dated ahead, like a trip you already paid for, still count */
  return cache.entries.reduce((m, e) => e.date > m && e.date <= r.to ? e.date : m, t);
}
/* the period before, cut to the same number of days when this one is not over yet */
export function previousRange(r, full = false) {
  const end = effTo(r);
  if (range.kind === 'all' || end < r.from) return null;
  const partial = !full && end < r.to;
  if (range.kind === 'month') {
    const pym = addMonths(r.from.slice(0, 7), -1), pb = monthBounds(pym);
    if (!partial) return { from: pb.first, to: pb.last, label: monthLabel(pym) };
    const dayN = Math.min(Number(end.slice(8, 10)), Number(pb.last.slice(8, 10)));
    return { from: pb.first, to: pym + '-' + String(dayN).padStart(2, '0'), label: 'the same days last month', short: monthShort(pym) };
  }
  if (range.kind === 'year') {
    const py = String(Number(r.from.slice(0, 4)) - 1);
    return partial ? { from: py + '-01-01', to: py + end.slice(4), label: 'the same point last year', short: py } : { from: py + '-01-01', to: py + '-12-31', label: py, short: py };
  }
  if (range.kind === 'week') {
    const n = partial ? daysBetween(r.from, end) + 1 : 7;
    return { from: shiftDays(r.from, -7), to: shiftDays(r.from, n - 8), label: partial ? 'the same days last week' : 'the week before', short: 'last week' };
  }
  const n = daysBetween(r.from, end) + 1;
  return { from: shiftDays(r.from, -n), to: shiftDays(r.from, -1), label: n === 1 ? 'the day before' : 'the ' + n + ' days before', short: 'before' };
}

export function buckets(from, to, byDate) {
  const n = daysBetween(from, to) + 1;
  const items = [];
  if (n <= 0) return { items, unit: 'day', unitTitle: 'by day' };
  if (n <= 62) {
    for (let d = from; d <= to; d = shiftDays(d, 1)) items.push({ label: String(Number(d.slice(8))), title: fmtDay(d), value: byDate.get(d) || 0, date: d, highlight: d === anDay });
    return { items, unit: 'day', unitTitle: 'by day' };
  }
  if (n <= 400) {
    for (let w = startOfWeek(from); w <= to; w = shiftDays(w, 7)) {
      let v = 0; for (let i = 0; i < 7; i++) { const d = shiftDays(w, i); if (d >= from && d <= to) v += byDate.get(d) || 0; }
      items.push({ label: dateOf(w).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), title: 'Week of ' + fmtDate(w), value: v, date: w });
    }
    return { items, unit: 'week', unitTitle: 'by week' };
  }
  for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = addMonths(ym, 1)) {
    const mb = monthBounds(ym); let v = 0;
    byDate.forEach((val, d) => { if (d >= mb.first && d <= mb.last) v += val; });
    items.push({ label: monthShort(ym), title: monthLabel(ym), value: v, date: ym + '-15' });
  }
  return { items, unit: 'month', unitTitle: 'by month' };
}
