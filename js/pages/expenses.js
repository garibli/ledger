/* Expenses page. */
import { CAT_EMOJI, CUR_NAME, SUB_EMOJI, SYM } from '../core/config.js';
import { cache, rates, ui } from '../core/state.js';
import { clear, h } from '../core/dom.js';
import { money, num, parseAmount, signed } from '../core/format.js';
import { addMonths, dayTitle, fmtDay, monthBounds, monthLabel, shiftDays, todayStr } from '../core/dates.js';
import { load, save } from '../core/storage.js';
import { base, conv, fmtRate, ratesReady, tryPerUsd } from '../core/rates.js';
import { catBars, countEl } from '../ui/charts.js';
import { catLabel, currencyBar, delBtn, emojiFor, empty, entriesPdfBtn, pageHead, section, seg } from '../ui/components.js';
import { beginView } from '../core/nav.js';
import { sumByCur } from '../core/calc.js';
import { layerBadge } from '../features/layers.js';
import { inBase, sumBase } from '../features/runway.js';
import { tripBanner, tripsPanel } from './trips.js';
import { editEntry, openEntrySheet } from '../features/entry-sheet.js';
import { acctById, entryLink, removeEntry } from '../features/accounts.js';
import { fetchLiveRates, openRatesSheet } from '../features/markets.js';

/* ══════════════════════════ EXPENSES ══════════════════════════ */
export const ENTRY_CURS = ['GBP', 'AZN', 'USD', 'EUR', 'TRY'];
/* what you can type an expense in */
export const EXP_CURS = ['GBP', 'AZN', 'USD', 'EUR', 'TRY'];
export function renderExpenses() {
  const root = beginView('expenses');
  root.appendChild(pageHead('expenses', { label: 'Add', onclick: () => openEntrySheet() }, cache.entries.length ? entriesPdfBtn() : null));
  root.appendChild(currencyBar());
  const ready = ratesReady(), b = base();

  const day = ui.day, t = todayStr();
  const dateInput = h('input', { type: 'date', value: day, 'aria-label': 'Pick a day',
    onchange: e => { if (e.target.value) { ui.day = e.target.value; ui.month = ui.day.slice(0, 7); renderExpenses(); } } });
  root.appendChild(h('div', { class: 'datebar' },
    h('button', { class: 'nav-btn', 'aria-label': 'Previous day', onclick: () => stepDay(-1) }, '‹'),
    h('label', { class: 'date-pill', onclick: () => { try { dateInput.showPicker?.(); } catch { /* not allowed */ } } },
      h('span', { class: 'emo', 'aria-hidden': 'true' }, '📅'), h('span', null, dayTitle(day)), dateInput),
    h('button', { class: 'nav-btn', 'aria-label': 'Next day', onclick: () => stepDay(1) }, '›'),
    day !== t ? h('button', { class: 'btn btn-soft sm', onclick: () => { ui.day = todayStr(); ui.month = ui.day.slice(0, 7); renderExpenses(); } }, 'Back to today') : null));

  const dayRows = cache.entries.filter(e => e.date === day);
  const out = sumByCur(dayRows, 'expense'), inc = sumByCur(dayRows, 'income');
  const order = c => (c === b ? 0 : 1);
  const outCurs = ENTRY_CURS.filter(c => out[c] > 0).sort((x, y) => order(x) - order(y));
  const inCurs = ENTRY_CURS.filter(c => inc[c] > 0);
  let nums, subBits = null, inBits;
  if (ready) {
    /* everything in the currency you picked, the original amounts as small chips */
    const okC = c => Number.isFinite(conv(1, c, b));
    const total = outCurs.filter(okC).reduce((a, c) => a + conv(out[c], c, b), 0);
    const stuck = outCurs.filter(c => !okC(c));
    nums = total > 0 || !stuck.length ? countEl(total, v => money(v, b)) : stuck.map(c => countEl(out[c], v => money(v, c)));
    if (outCurs.some(c => c !== b)) subBits = [outCurs.map((c, i) => [i ? h('span', { 'aria-hidden': 'true' }, '+') : null, h('span', { class: 'chip neutral' }, money(out[c], c))]),
      h('span', null, stuck.length ? 'no rate for ' + stuck.map(c => SYM[c]).join(' ') + ' yet, tap ↻ Live rates' : 'converted at your rates')];
    const inTotal = inCurs.filter(okC).reduce((a, c) => a + conv(inc[c], c, b), 0);
    inBits = inTotal > 0 ? h('span', { class: 'chip good' }, signed(inTotal, b) + ' in') : null;
  } else {
    if (outCurs.length) nums = outCurs.map(c => countEl(out[c], v => money(v, c)));
    else nums = h('span', { class: 'hero-num zero' }, money(0, load('ledger.lastCur', 'GBP')));
    inBits = inCurs.map(c => h('span', { class: 'chip good' }, signed(inc[c], c) + ' in'));
  }
  root.appendChild(h('div', { class: 'hero' },
    h('div', { class: 'hero-label' }, day === t ? 'Spent today' : 'Spent on ' + fmtDay(day)),
    h('div', { class: 'hero-nums' + (!ready && outCurs.length > 1 ? ' two' : '') }, nums),
    h('div', { class: 'hero-sub' }, subBits, inBits,
      h('span', null, dayRows.length ? dayRows.length + (dayRows.length === 1 ? ' entry' : ' entries') : 'Nothing logged yet'))));

  const banner = tripBanner();
  if (banner) root.appendChild(banner);
  const left = h('div');
  left.appendChild(dayRows.length
    ? h('div', { class: 'list' }, dayRows.map(e => entryRow(e)))
    : h('div', { class: 'list' }, empty('🧾', 'Nothing logged for this day.', { label: 'Add an expense', onclick: () => openEntrySheet() })));

  /* last 7 days, grouped */
  const groups = [];
  for (let i = 0; i < 7; i++) {
    const d = shiftDays(t, -i);
    if (d === day) continue;
    const rows = cache.entries.filter(e => e.date === d);
    if (rows.length) groups.push([d, rows]);
  }
  const recent = h('div', { class: 'list' });
  if (!groups.length) recent.appendChild(empty('📅', 'No other entries in the last 7 days.'));
  groups.forEach(([d, rows]) => {
    const o = sumByCur(rows, 'expense');
    let tot;
    if (ready) { const v = sumBase(rows.filter(e => e.type === 'expense'), b); tot = v > 0 ? money(v, b) : ''; }
    else tot = ENTRY_CURS.filter(c => o[c] > 0).map(c => money(o[c], c)).join(' and ');
    recent.appendChild(h('div', { class: 'group-head' }, h('span', null, dayTitle(d)), h('span', { class: 'gtot' }, tot ? tot + ' spent' : '')));
    rows.forEach(e => recent.appendChild(entryRow(e)));
  });
  left.appendChild(section('Last 7 days', null, recent));

  /* month card */
  const ym = ui.month, mb = monthBounds(ym);
  const mRows = cache.entries.filter(e => e.date >= mb.first && e.date <= mb.last);
  const mCurs = ENTRY_CURS.filter(c => mRows.some(e => (e.currency || 'GBP') === c));
  const split = !ready || load('ledger.monthSplit', false);
  const monthPanel = h('div', { class: 'panel' },
    h('div', { class: 'month-nav' },
      h('div', { class: 't' }, monthLabel(ym)),
      h('div', { class: 'btns' },
        h('button', { class: 'nav-btn', 'aria-label': 'Previous month', onclick: () => { ui.month = addMonths(ui.month, -1); renderExpenses(); } }, '‹'),
        h('button', { class: 'nav-btn', 'aria-label': 'Next month', onclick: () => { ui.month = addMonths(ui.month, 1); renderExpenses(); } }, '›'))),
    ready && mRows.length ? h('div', { class: 'field' }, seg([['all', 'All in ' + SYM[b]], ['split', 'Each currency']], split ? 'split' : 'all',
      v => { save('ledger.monthSplit', v === 'split'); renderExpenses(); }, { full: true })) : null,
    mRows.length ? (split ? mCurs.map(c => currencyBlock(mRows, c)) : convertedBlock(mRows, b)) : empty('🗓️', 'Nothing logged in ' + monthLabel(ym) + '.'));

  root.appendChild(h('div', { class: 'grid-2' }, left, h('div', { class: 'stack-tight' }, cache.trips.length ? tripsPanel() : null, converterPanel(), monthPanel, cache.trips.length ? null : tripsPanel())));
  ui.flashKey = null;
}
function stepDay(n) { ui.day = shiftDays(ui.day, n); ui.month = ui.day.slice(0, 7); renderExpenses(); }
/* a soft colour for each category, used by the Mint style behind the emoji */
const CAT_TINT = { 'Restaurant': '#FF7A66', 'Food Order': '#FF9F43', 'Market': '#2EE6B0', 'Meat': '#FF5C7A', 'Cigarettes': '#9AA5B8', 'Transport': '#5AB8FF', 'Trip': '#4FD1FF',
  'Shopping': '#FF9BC2', 'Health': '#4BE38C', 'Entertainment': '#B89CFF', 'Housing': '#8FB4FF', 'Monthly Payments': '#FFC94A', 'Date & Romantic': '#FF6FA8', 'Laundry': '#7BE0FF', 'Barber': '#D7A97A', 'Fees': '#A0A8B8', 'Other': '#8C96A8' };
export function catTint(e) { return e?.type === 'income' ? '#4BE38C' : CAT_TINT[e?.category] || '#8C96A8'; }
export function entryRow(e) {
  const cur = e.currency || 'GBP', isIn = e.type === 'income';
  const key = e.date + '|' + e.description + '|' + num(e.amount);
  const sign = isIn ? '+' : '−';
  const canEdit = e.id != null;
  return h('div', { class: 'row' + (ui.flashKey === key ? ' row-new' : '') + (canEdit ? ' row-edit' : ''),
      onclick: canEdit ? ev => { if (!ev.target.closest('button')) editEntry(e); } : null },
    h('div', { class: 'bubble emo' + (canEdit ? ' tap' : '') + (isIn ? ' in' : ''), role: canEdit ? 'button' : null, tabindex: canEdit ? 0 : null, title: canEdit ? 'Edit' : null, 'aria-label': canEdit ? 'Edit ' + e.description : null, style: { '--tint': catTint(e) },
      onkeydown: ev => { if ((ev.key === 'Enter' || ev.key === ' ') && canEdit) { ev.preventDefault(); editEntry(e); } } }, emojiFor(e)),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, e.description), h('div', { class: 'row-sub' }, catLabel(e), (() => { const l = entryLink(e), a = l && acctById(l.a); return a ? h('span', { class: 'acct-tag' }, (isIn ? 'into ' : 'from ') + a.name) : null; })(), layerBadge(e))),
    h('div', null,
      h('div', { class: 'amt' + (isIn ? ' in' : '') }, sign + money(num(e.amount), cur))),
    delBtn(() => removeEntry(e), 'Delete ' + e.description));
}
/* the month in one currency: everything converted at your rates */
function convertedBlock(rows, b) {
  const inc = sumBase(rows.filter(e => e.type === 'income'), b);
  const expRows = rows.filter(e => e.type === 'expense');
  const exp = sumBase(expRows, b), net = inc - exp;
  const others = ENTRY_CURS.filter(c => c !== b && rows.some(e => (e.currency || 'GBP') === c));
  return h('div', { class: 'cur-block' },
    h('div', { class: 'cur-head' }, h('span', { class: 'cur-sym' }, SYM[b]), 'All in ' + CUR_NAME[b].toLowerCase(),
      others.length ? h('span', { class: 'chip neutral', style: { marginLeft: 'auto' } }, others.map(c => SYM[c]).join(' ') + ' converted') : null),
    h('div', { class: 'mini3' },
      h('div', { class: 'mini' }, h('div', { class: 'mini-l' }, 'In'), h('div', { class: 'mini-v in' }, money(inc, b))),
      h('div', { class: 'mini' }, h('div', { class: 'mini-l' }, 'Out'), h('div', { class: 'mini-v' }, money(exp, b))),
      h('div', { class: 'mini' }, h('div', { class: 'mini-l' }, 'Net'), h('div', { class: 'mini-v ' + (net >= 0 ? 'in' : 'bad') }, money(net, b)))),
    exp > 0 ? catBars(categoryRows(expRows, e => inBase(e, b)), b, { max: 6 }) : null);
}
/* quick converter between pounds, manat and dollars, using the same rates as every page */
const CV_BASE = [['GBP', '£'], ['AZN', '₼'], ['USD', '$']];
const cvCurs = () => [...CV_BASE, ...(rates.eurAzn > 0 ? [['EUR', '€']] : []), ...(tryPerUsd() ? [['TRY', '₺']] : [])];
function converterPanel() {
  const head = h('div', { class: 'month-nav' }, h('div', { class: 't' }, '💱 Converter'),
    h('button', { class: 'btn btn-ghost sm', onclick: e => fetchLiveRates(e.currentTarget) }, '↻ Live rates'));
  if (!ratesReady()) return h('div', { class: 'panel' }, head,
    h('div', { class: 'hint box' }, 'Add your two exchange rates once and the converter works here and on every page.'),
    h('button', { class: 'btn btn-soft sm', style: { marginTop: '12px' }, onclick: openRatesSheet }, 'Set rates'));
  if (!ui.cvFrom) ui.cvFrom = base();
  const amount = h('input', { class: 'cv-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', value: ui.cvAmt || '', 'aria-label': 'Amount to convert', autocomplete: 'off', enterkeyhint: 'done' });
  const list = h('div', { class: 'cv-list' });
  const paint = () => {
    clear(list);
    const a = parseAmount(amount.value), from = ui.cvFrom;
    cvCurs().filter(([c]) => c !== from).forEach(([c]) => {
      const v = conv(a, from, c), one = conv(1, from, c);
      list.appendChild(h('button', { type: 'button', class: 'cv-row', title: 'Convert from ' + CUR_NAME[c].toLowerCase() + ' instead',
        onclick: () => { ui.cvAmt = a ? String(Number(v.toFixed(2))) : ''; ui.cvFrom = c; amount.value = ui.cvAmt; fromSeg.replaceWith(fromSeg = makeSeg()); paint(); } },
        h('span', { class: 'cur-sym' }, SYM[c]),
        h('span', { class: 'cv-name' }, CUR_NAME[c], h('span', { class: 'cv-rate' }, SYM[from] + '1 = ' + SYM[c] + fmtRate(one))),
        h('span', { class: 'cv-val' }, money(v, c))));
    });
  };
  const makeSeg = () => seg(cvCurs(), ui.cvFrom, v => { ui.cvFrom = v; paint(); });
  let fromSeg = makeSeg();
  amount.addEventListener('input', () => { ui.cvAmt = amount.value; paint(); });
  amount.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); amount.blur(); } });
  paint();
  const stamp = rates.at ? 'Live rates from ' + new Date(rates.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : 'Using the rates you typed in.';
  return h('div', { class: 'panel' }, head,
    h('div', { class: 'cv-top' }, amount, fromSeg), list,
    h('div', { class: 'foot-note' }, stamp + ' Tap a result to convert from it.'));
}
export function categoryRows(rows, valueOf) {
  const map = new Map();
  rows.forEach(e => {
    const v = valueOf(e);
    if (!Number.isFinite(v) || v <= 0) return;
    const k = e.category || 'Other';
    const r = map.get(k) || { key: k, label: k, emoji: CAT_EMOJI[k] || '📦', value: 0, subs: new Map() };
    r.value += v;
    if (e.subcategory) r.subs.set(e.subcategory, (r.subs.get(e.subcategory) || 0) + v);
    map.set(k, r);
  });
  return [...map.values()].sort((a, b) => b.value - a.value).map(r => {
    if (r.subs.size) r.sub = [...r.subs.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => (SUB_EMOJI[n] || CAT_EMOJI[n] || '') + ' ' + n).join(', ');
    return r;
  });
}
export function currencyBlock(rows, cur) {
  const cRows = rows.filter(e => (e.currency || 'GBP') === cur);
  const inc = cRows.filter(e => e.type === 'income').reduce((a, e) => a + num(e.amount), 0);
  const exp = cRows.filter(e => e.type === 'expense').reduce((a, e) => a + num(e.amount), 0);
  const net = inc - exp;
  return h('div', { class: 'cur-block' },
    h('div', { class: 'cur-head' }, h('span', { class: 'cur-sym' }, SYM[cur]), CUR_NAME[cur]),
    h('div', { class: 'mini3' },
      h('div', { class: 'mini' }, h('div', { class: 'mini-l' }, 'In'), h('div', { class: 'mini-v in' }, money(inc, cur))),
      h('div', { class: 'mini' }, h('div', { class: 'mini-l' }, 'Out'), h('div', { class: 'mini-v' }, money(exp, cur))),
      h('div', { class: 'mini' }, h('div', { class: 'mini-l' }, 'Net'), h('div', { class: 'mini-v ' + (net >= 0 ? 'in' : 'bad') }, money(net, cur)))),
    exp > 0 ? catBars(categoryRows(cRows.filter(e => e.type === 'expense'), e => num(e.amount)), cur, { max: 6 }) : null);
}
