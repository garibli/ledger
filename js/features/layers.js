/* Everyday, fixed and big spending. */
import { db } from '../core/config.js';
import { anMode, cache } from '../core/state.js';
import { h } from '../core/dom.js';
import { money } from '../core/format.js';
import { daysBetween, fmtDate } from '../core/dates.js';
import { save } from '../core/storage.js';
import { base, conv, fmtShown, lens, limitOn, putLens, ratesReady } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { section, seg } from '../ui/components.js';
import { renderAll } from '../core/data.js';
import { entryRow } from '../pages/expenses.js';
import { shortDate } from '../analysis/range.js';
import { inBase, sumBase } from './runway.js';
import { limitPerDay } from './daily-limit.js';

/* ══════════════════════════ three layers ══════════════════════════
   Every payment is one of three kinds:
     ☕ everyday   what you spend day to day, monthly payments included. The daily limit is about these.
     🏠 fixed      costs you just have to pay: Housing (dorm, rent)
     ⚡ big        rare, large money moves: the scholarship arriving, a laptop, a flight
   The app sorts them by itself: Housing is fixed (monthly payments are normal spending), and anything ten times your
   daily limit (at least £250) is a big move. Income has to be twenty times that. You can change any one by hand; that is saved in the
   entries.layer column when it exists. Balances and net worth always count everything. */
export const FIXED_CATS = new Set(['Housing']);
/* monthly payments are normal spending, never a big move however large */
const NOT_IN_PACE = new Set(['Monthly Payments']);
export const LAYERS = { everyday: { emo: '☕', name: 'Everyday', note: 'day to day spending' }, fixed: { emo: '🏠', name: 'Fixed cost', note: 'rent, dorm' }, big: { emo: '⚡', name: 'Big move', note: 'rare and large' } };
export function setLens(v) { putLens(v === 'all' ? 'all' : 'everyday'); save('ledger.lens', lens); renderAll(); }
/* the size that makes a payment a big move, in the currency b */
let layerMemo = new WeakMap(), bigMemo = null;
export function resetLayers() { layerMemo = new WeakMap(); bigMemo = null; }   // after data, rates or the limit change
export function bigLine(b) {
  if (bigMemo && bigMemo.b === b) return bigMemo.v;
  const L = limitOn() ? limitPerDay(b) : NaN, floor = conv(250, 'GBP', b);
  const v = Math.max(Number.isFinite(L) ? L * 10 : 0, Number.isFinite(floor) ? floor : 250);
  if (ratesReady()) bigMemo = { b, v };
  return v;
}
export function autoLayer(e, b = base()) {
  if (e.type === 'expense' && FIXED_CATS.has(e.category)) return 'fixed';
  if (e.type === 'expense' && NOT_IN_PACE.has(e.category)) return 'everyday';   // monthly payments are never a big move, however large
  const v = ratesReady() ? inBase(e, b) : NaN;
  /* income needs to be far bigger: a monthly stipend or salary is normal income, a whole year of it at once is a big move */
  return Number.isFinite(v) && v >= bigLine(b) * (e.type === 'income' ? 20 : 1) ? 'big' : 'everyday';
}
export function layerOf(e) {
  if (LAYERS[e.layer]) return e.layer;
  let v = layerMemo.get(e);
  if (!v) { v = autoLayer(e); if (ratesReady()) layerMemo.set(e, v); }
  return v;
}
export const isEveryday = e => layerOf(e) === 'everyday';
export const lensKeep = e => lens === 'all' || isEveryday(e);
/* does the expenses table have the layer column? null when there is nothing to tell by */
export const layerCol = () => cache.entries.length ? ('layer' in cache.entries[0]) : null;

/* spending and income in a period. These follow the Everyday / Everything switch */
export function spendRows(from, to) { return cache.entries.filter(e => e.type === 'expense' && e.date >= from && e.date <= to && lensKeep(e)); }
export function incomeRows(from, to) { return cache.entries.filter(e => e.type === 'income' && e.date >= from && e.date <= to && lensKeep(e)); }
/* everyday spending only, whatever the switch says: the daily limit uses this */
export function everydaySpend(from, to) { return cache.entries.filter(e => e.type === 'expense' && e.date >= from && e.date <= to && isEveryday(e)); }
/* everything, whatever the switch says */
export function allSpend(from, to) { return cache.entries.filter(e => e.type === 'expense' && e.date >= from && e.date <= to); }
export function outsideRows(from, to) { return cache.entries.filter(e => e.date >= from && e.date <= to && !isEveryday(e)); }

/* the switch itself */
export function lensSwitch(extra = '') {
  return h('div', { class: 'lens-switch ' + extra, role: 'group', 'aria-label': 'What the numbers count' },
    seg([['everyday', '☕ Everyday'], ['all', '🌐 Everything']], lens, setLens));
}
/* a small badge on rows that are not everyday; tap it to change what the payment counts as */
export function layerBadge(e) {
  const l = layerOf(e);
  if (l === 'everyday' && !e.layer) return null;
  return h('button', { type: 'button', class: 'layer-badge lb-' + l, title: 'Counts as ' + LAYERS[l].name.toLowerCase() + (e.layer ? ' (set by you)' : ' (sorted by the app)') + '. Tap to change.',
    onclick: ev => { ev.stopPropagation(); openLayerSheet(e); } }, LAYERS[l].emo + ' ' + LAYERS[l].name);
}
function openLayerSheet(e) {
  const auto = autoLayer(e), cur = layerOf(e), has = layerCol() !== false;
  const pick = async v => {
    const val = v === auto ? null : v;              // choosing what the app would pick anyway clears your choice
    if (!has) return;
    const { error } = await db.from('entries').update({ layer: val }).eq('id', e.id);
    if (error) return toast(/layer/.test(error.message) ? 'Run the layers SQL in Supabase first' : 'Could not change it: ' + error.message, 'error');
    e.layer = val; closeSheet(); toast(e.description + ' now counts as ' + LAYERS[v].name.toLowerCase()); renderAll();
  };
  openSheet('What does this count as?', h('div', null,
    h('div', { class: 'hint box', style: { marginBottom: '14px' } }, h('b', null, e.description), ', ' + fmtShown(e.amount, e.currency || 'GBP') + ' on ' + fmtDate(e.date) + '. The app sorted it as ' + LAYERS[auto].emo + ' ' + LAYERS[auto].name.toLowerCase() + '.'),
    h('div', { class: 'layer-pick' }, Object.entries(LAYERS).map(([k, L]) => h('button', { type: 'button', class: 'layer-opt' + (k === cur ? ' on' : ''), disabled: !has || null, onclick: () => pick(k) },
      h('span', { class: 'emo', 'aria-hidden': 'true' }, L.emo), h('span', null, h('b', null, L.name), h('small', null, L.note)), k === auto ? h('span', { class: 'chip neutral' }, 'auto') : null))),
    has ? null : h('div', { class: 'hint box', style: { marginTop: '14px' } }, 'To change it by hand, run supabase/layers.sql once in Supabase (SQL Editor, New query, Paste, Run). Until then the app keeps sorting by itself.'),
    h('div', { class: 'hint', style: { marginTop: '12px' } }, 'Whatever you pick, your balances and net worth still count it. This only changes the everyday numbers.')));
}

/* the period's fixed costs and big moves, so nothing kept out of the everyday numbers is hidden */
export function outsideSection(r, end, b) {
  const rows = outsideRows(r.from, end).filter(e => anMode === 'income' ? e.type === 'income' : e.type === 'expense' || layerOf(e) === 'big');
  if (!rows.length) return null;
  const out = rows.filter(e => e.type === 'expense'), inn = rows.filter(e => e.type === 'income');
  const totOut = sumBase(out, b), totIn = sumBase(inn, b);
  const span = Math.max(1, daysBetween(r.from, end));
  const pos = d => Math.min(100, Math.max(0, daysBetween(r.from, d) / span * 100));
  /* a thin timeline with a marker for each one */
  const line = h('div', { class: 'mv-line', 'aria-hidden': 'true' },
    h('i', { class: 'mv-rail' }),
    ...rows.slice(0, 24).map(e => h('span', { class: 'mv-dot ' + (e.type === 'income' ? 'in' : 'lb-' + layerOf(e)), style: { left: pos(e.date) + '%' }, title: e.description + ', ' + fmtShown(e.amount, e.currency || 'GBP') }, LAYERS[layerOf(e)].emo)),
    h('span', { class: 'mv-end l' }, shortDate(r.from)), h('span', { class: 'mv-end r' }, shortDate(end)));
  const list = h('div', { class: 'list flat' }, [...rows].sort((x, y) => y.date.localeCompare(x.date)).map(e => entryRow(e)));
  const note = lens === 'all'
    ? 'Counted in the numbers above, because Everything is on.'
    : 'Kept out of the everyday numbers above. Your balances still count them. Switch to 🌐 Everything to include them.';
  const sums = [totOut ? money(totOut, b) + ' out' : null, totIn ? money(totIn, b) + ' in' : null].filter(Boolean).join(', ');
  return section('Fixed costs and big moves', sums + '. ' + note, h('div', { class: 'panel mv-panel' }, line, list));
}
