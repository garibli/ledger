/* Date helpers. */

/* ══════════════════════════ date helpers ══════════════════════════ */
export function todayStr() { return new Date().toLocaleDateString('en-CA'); }
export function dateOf(s) { return new Date(s + 'T12:00:00'); }
export function iso(d) { return d.toLocaleDateString('en-CA'); }
export function shiftDays(s, n) { const d = dateOf(s); d.setDate(d.getDate() + n); return iso(d); }
export function daysBetween(a, b) { return Math.round((dateOf(b) - dateOf(a)) / 86400000); }
export function startOfWeek(s) { const d = dateOf(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); }
export function addMonths(ym, n) { const d = dateOf(ym + '-15'); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); }
export function monthBounds(ym) { const d = dateOf(ym + '-15'); d.setMonth(d.getMonth() + 1, 0); return { first: ym + '-01', last: iso(d) }; }
export function monthLabel(ym) { return dateOf(ym + '-15').toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
export function monthShort(ym) { return dateOf(ym + '-15').toLocaleString('en-GB', { month: 'short' }); }
export function fmtDay(s) { return dateOf(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); }
export function fmtDate(s) { return dateOf(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
export function dayTitle(s) {
  const t = todayStr();
  if (s === t) return 'Today';
  if (s === shiftDays(t, -1)) return 'Yesterday';
  return fmtDay(s);
}
export function weekdayIndex(s) { return (dateOf(s).getDay() + 6) % 7; }
