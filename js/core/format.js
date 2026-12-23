/* Money and number formats. */
import { SYM } from './config.js';

/* ══════════════════════════ format helpers ══════════════════════════ */
export const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/* quantities, grams and exchange rates: a comma is always a decimal point */
export function parseNum(v) { const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; }
/* money, however you write it: 1250.50  1,250.50  1.250,50  1250,50  1,250  £12 */
export function parseAmount(v) {
  let t = String(v ?? '').replace(/[\s£$€₼₺]/g, '').replace(/^−/, '-');
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) t = /^-?[1-9]\d{0,2}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : 0;
}
/* a box that must hold a number: empty or words is not zero */
export const hasNumber = v => /\d/.test(String(v ?? ''));
export function money(n, cur, dp = 2) {
  const v = Math.abs(num(n)).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return (num(n) < 0 ? '−' : '') + (SYM[cur] || '') + v;
}
export function signed(n, cur) { return (num(n) >= 0 ? '+' : '−') + (SYM[cur] || '') + Math.abs(num(n)).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
export function compact(n, cur) {
  const sy = SYM[cur] || '', a = Math.abs(n);
  if (a >= 1e6) return sy + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (a >= 1e3) return sy + (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  if (a > 0 && a < 10) return sy + n.toFixed(1).replace(/\.0$/, '');
  return sy + Math.round(n);
}
export function pct(n, dp = 1) { return (num(n) >= 0 ? '+' : '−') + Math.abs(num(n)).toFixed(dp) + '%'; }
export function plainPct(n, dp = 1) { return num(n).toFixed(dp) + '%'; }
export function grams(n) { return num(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' g'; }
export function qty(n) { return num(n).toLocaleString('en-GB', { maximumFractionDigits: 4 }); }
