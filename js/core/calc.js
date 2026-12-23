/* Totals: holdings, trades, gold, net worth. */
import { KARAT_FINENESS, SERIES } from './config.js';
import { cache, goldSpot, rates, trGold } from './state.js';
import { num } from './format.js';
import { conv } from './rates.js';

/* ══════════════════════════ calculations ══════════════════════════ */
export function sumByCur(rows, type) {
  const o = { GBP: 0, AZN: 0 };
  rows.forEach(r => { if (r.type !== type) return; const c = r.currency || 'GBP'; o[c] = (o[c] || 0) + num(r.amount); });
  return o;
}
export function tradeMath(t) {
  const cost = num(t.quantity) * num(t.price_per_share), comm = num(t.commission);
  const total = t.side === 'Sell' ? comm - cost : cost + comm;
  return { cost, comm, total, azn: t.fx_rate ? total * num(t.fx_rate) : null };
}
function tickerOrder() {
  const seen = [];
  [...cache.trades].sort((a, b) => (a.trade_date + (a.created_at || '')).localeCompare(b.trade_date + (b.created_at || '')))
    .forEach(t => { if (!seen.includes(t.ticker)) seen.push(t.ticker); });
  return seen;
}
export function tickerColor(ticker) { const i = tickerOrder().indexOf(ticker); return i >= 0 && i < SERIES.length ? SERIES[i] : 'var(--muted)'; }
export function buildHoldings() {
  const map = new Map();
  cache.trades.forEach(t => {
    const m = tradeMath(t);
    const hd = map.get(t.ticker) || { ticker: t.ticker, shares: 0, netUsd: 0, azn: 0 };
    hd.shares += (t.side === 'Sell' ? -1 : 1) * num(t.quantity);
    hd.netUsd += m.total; hd.azn += m.azn || 0;
    map.set(t.ticker, hd);
  });
  const all = [...map.values()];
  const open = all.filter(x => Math.abs(x.shares) > 1e-5), closed = all.filter(x => Math.abs(x.shares) <= 1e-5);
  open.forEach(x => {
    x.price = cache.prices[x.ticker] ?? null;
    x.value = x.price !== null ? x.shares * x.price : null;
    x.gain = x.value !== null ? x.value - x.netUsd : null;
    x.avg = x.shares ? x.netUsd / x.shares : 0;
  });
  const order = tickerOrder();
  open.sort((a, b) => order.indexOf(a.ticker) - order.indexOf(b.ticker));
  return { open, closed };
}
export function portfolioUsd() { return buildHoldings().open.filter(x => x.value !== null).reduce((a, x) => a + x.value, 0); }
export const fineness = k => KARAT_FINENESS[Number(k)] ?? (Number(k) / 24);
export const pureGrams = g => num(g.grams) * fineness(g.karat);
/* what a Turkish jeweller would pay today, using the buy price for that karat */
function shopPriceTry(i) { const r = shopRate(i); return r === null ? null : num(i.grams) * r; }
function shopValueTry() {
  if (!trGold?.items || !cache.gold.length) return null;
  let t = 0;
  for (const i of cache.gold) { const v = shopPriceTry(i); if (v === null) return null; t += v; }
  return t;
}
/* per gram price the shop pays for this piece's karat, in lira */
export function shopRate(i) {
  const it = trGold?.items; if (!it) return null;
  const k = Number(i.karat);
  const per = k >= 24 ? (it.has || it.gram) : k === 22 ? it.k22 : k === 18 ? it.k18 : k === 14 ? it.k14 : null;
  if (per) return per.buy;
  const pure = it.has || it.gram;                       // other karats: pure gold content at the has price
  return pure ? pure.buy * fineness(k) : null;
}
/* one piece: { v, cur } from the Turkish table, or from the world price if that is all we have */
export function pieceValue(i) {
  const t = shopPriceTry(i);
  if (t !== null) return { v: t, cur: 'TRY' };
  return goldSpot.price ? { v: pureGrams(i) * num(goldSpot.price), cur: goldSpot.cur } : null;
}
/* all gold together: { v, cur, src: 'table' | 'world' } */
export function goldValue() {
  const t = shopValueTry();
  if (t !== null) return { v: t, cur: 'TRY', src: 'table' };
  if (!goldSpot.price) return null;
  return { v: cache.gold.reduce((a, i) => a + pureGrams(i), 0) * num(goldSpot.price), cur: goldSpot.cur, src: 'world' };
}
export function goldValueTotal() { const g = goldValue(); return g ? g.v : null; }
function cashIn(b) { return cache.accounts.reduce((a, x) => { const v = conv(x.balance, x.currency, b); return a + (Number.isFinite(v) ? v : 0); }, 0); }
export function netWorthParts(b) {
  const inv = conv(portfolioUsd(), 'USD', b);
  const gv = goldValue();
  const gold = gv === null ? 0 : conv(gv.v, gv.cur, b);
  const cash = cashIn(b);
  const investments = Number.isFinite(inv) ? inv : 0, goldV = Number.isFinite(gold) ? gold : 0;
  return { investments, gold: goldV, cash, total: investments + goldV + cash };
}
export function snapTotalIn(snap, b) {
  const r = { gbpAzn: num(snap.gbp_azn) || rates.gbpAzn, usdAzn: num(snap.usd_azn) || rates.usdAzn };
  const v = conv(snap.total, snap.base_currency, b, r);
  return Number.isFinite(v) ? v : null;
}
