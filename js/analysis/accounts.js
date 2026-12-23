/* Which card or account paid. */
import { ACCOUNT_KINDS, CAT_EMOJI, SERIES, SYM } from '../core/config.js';
import { cache } from '../core/state.js';
import { h } from '../core/dom.js';
import { money, num } from '../core/format.js';
import { load, save } from '../core/storage.js';
import { conv } from '../core/rates.js';
import { hideTip, setTipOwner, showTip } from '../ui/toast.js';
import { finePointer } from '../ui/sheet.js';
import { countEl, stackChart } from '../ui/charts.js';
import { section } from '../ui/components.js';
import { primaryAction } from '../core/nav.js';
import { buckets, previousRange } from './range.js';
import { incomeRows, spendRows } from '../features/layers.js';
import { inBase } from '../features/runway.js';
import { matchCat, matchQ, setAnDay, setAnLimit } from './filters.js';
import { renderAnalysis } from '../pages/analysis.js';
import { calmMotion, spark } from './visuals.js';
import { acctById, entryLink } from '../features/accounts.js';

/* ══════════════ cards and accounts: where the money came out of ══════════════ */
export let anAcct = load('ledger.anAcct', null);           // an account id, '__none' for not linked, or null for all
export function setAcct(id) { anAcct = id; save('ledger.anAcct', id); setAnDay(null); setAnLimit(30); renderAnalysis(); }
/* which account an entry used, or '__none' */
export function acctKey(e) { const l = entryLink(e); return l && acctById(l.a) ? String(l.a) : '__none'; }
/* what an entry moved in the account's own money: the saved amount, or a conversion if it was not saved */
function ownAmt(e) {
  const l = entryLink(e), a = l && acctById(l.a);
  if (!a) return NaN;
  if (Number.isFinite(l.v) && l.v !== 0) return Math.abs(l.v);
  return conv(e.amount, e.currency || 'GBP', a.currency);
}
export function matchAcct(e) { return !anAcct || acctKey(e) === String(anAcct); }
export const acctName = id => id === '__none' ? 'Not linked' : acctById(id)?.name || 'Account';
export const acctEmo = id => id === '__none' ? '🔗' : (ACCOUNT_KINDS[acctById(id)?.kind] || ACCOUNT_KINDS.other)[0];
const acctColor = id => { if (id === '__none') return 'var(--bar-muted)'; const i = cache.accounts.findIndex(a => String(a.id) === String(id)); return ACCT_SERIES[(i < 0 ? 7 : i) % ACCT_SERIES.length]; };
/* account colours skip the orange early on, so it never sits next to an orange theme colour */
const ACCT_SERIES = ['var(--c1)', 'var(--c3)', 'var(--c7)', 'var(--c5)', 'var(--c4)', 'var(--c6)', 'var(--c8)', 'var(--c2)'];

/* the full section: a card for each account, the split over time, and what each account paid for */
export function accountsSection({ r, end, b, type }) {
  if (!cache.accounts.length) return null;
  const isIn = type === 'income';
  const pick = e => matchCat(e) && matchQ(e);
  const rows = (isIn ? incomeRows(r.from, end) : spendRows(r.from, end)).filter(pick);
  const prevR = previousRange(r);
  const prevRows = prevR ? (isIn ? incomeRows(prevR.from, prevR.to) : spendRows(prevR.from, prevR.to)).filter(pick) : [];
  const ids = [...cache.accounts.map(a => String(a.id)), '__none'];
  /* value is in the page currency so accounts can be compared; own is in the account's own currency */
  const stat = new Map(ids.map(id => [id, { id, cur: id === '__none' ? b : acctById(id).currency, value: 0, own: 0, count: 0, prev: 0, prevOwn: 0, byDate: new Map(), byDateOwn: new Map(), cats: new Map(), catsOwn: new Map() }]));
  rows.forEach(e => {
    const v = inBase(e, b); if (!Number.isFinite(v)) return;
    const k = acctKey(e), st = stat.get(k);
    const o = k === '__none' ? v : ownAmt(e), ov = Number.isFinite(o) ? o : 0;
    st.value += v; st.own += ov; st.count++;
    st.byDate.set(e.date, (st.byDate.get(e.date) || 0) + v);
    st.byDateOwn.set(e.date, (st.byDateOwn.get(e.date) || 0) + ov);
    st.cats.set(e.category || 'Other', (st.cats.get(e.category || 'Other') || 0) + v);
    st.catsOwn.set(e.category || 'Other', (st.catsOwn.get(e.category || 'Other') || 0) + ov);
  });
  prevRows.forEach(e => { const v = inBase(e, b); if (!Number.isFinite(v)) return; const k = acctKey(e), st = stat.get(k), o = k === '__none' ? v : ownAmt(e); st.prev += v; if (Number.isFinite(o)) st.prevOwn += o; });
  const total = rows.reduce((a, e) => { const v = inBase(e, b); return a + (Number.isFinite(v) ? v : 0); }, 0);
  const linked = total - stat.get('__none').value;
  const title = isIn ? 'Which account it went into' : 'Which card or account paid';
  const verb = isIn ? 'into' : 'from';

  /* nothing linked yet: explain how to start */
  if (linked <= 0 && !anAcct) {
    return section(title, 'Only entries you link to an account show here.',
      h('div', { class: 'panel acct-empty' },
        h('div', { class: 'acct-empty-cards', 'aria-hidden': 'true' }, cache.accounts.slice(0, 3).map((a, i) => h('i', { style: { '--ac': acctColor(String(a.id)), '--i': i } }))),
        h('div', null,
          h('b', null, 'No ' + (isIn ? 'income' : 'expenses') + ' linked to an account in this period'),
          h('p', null, 'When you add one, pick an account under ' + (isIn ? 'Goes into' : 'Paid from') + '. It will show up here with its own card, a chart over time and what it paid for.'),
          h('button', { class: 'btn btn-primary sm', onclick: () => primaryAction() }, isIn ? '＋ Add income' : '＋ Add expense'))));
  }

  const list = ids.map(id => stat.get(id)).filter(st => st.value > 0 || String(anAcct) === st.id || (st.id !== '__none' && st.prev > 0));
  list.sort((x, y) => (x.id === '__none') - (y.id === '__none') || y.value - x.value);

  /* the cards */
  const cards = h('div', { class: 'acct-cards' + (anAcct ? ' has-pick' : ''), role: 'list' }, list.map((st, i) => {
    const a = acctById(st.id), on = String(anAcct) === st.id;
    let chip = null;
    if (prevR && st.prevOwn > 0) { const d = (st.own - st.prevOwn) / st.prevOwn * 100; chip = Math.abs(d) < 1 ? h('span', { class: 'ac-chip' }, 'same') : h('span', { class: 'ac-chip' }, (d > 0 ? '▲ ' : '▼ ') + Math.abs(d).toFixed(0) + '%'); }
    else if (prevR && st.value > 0) chip = h('span', { class: 'ac-chip' }, 'new');
    const sp = st.byDateOwn.size ? (() => { const bk = buckets(r.from, end, st.byDateOwn); return bk.items.length > 1 ? spark(bk.items.map(x => x.value), { labels: bk.items.map(x => x.title), fmt: v => money(v, st.cur), kind: 'bars', color: st.id === '__none' ? 'var(--muted)' : 'rgba(255,255,255,.92)', height: 34 }) : null; })() : null;
    const card = h('div', { class: 'acct-card' + (st.id === '__none' ? ' none' : '') + (on ? ' on' : ''), role: 'listitem', style: { '--ac': acctColor(st.id), '--i': i } },
      h('button', { class: 'ac-hit', 'aria-pressed': on ? 'true' : 'false', 'aria-label': (on ? 'Show all accounts' : 'Show only ' + acctName(st.id)), onclick: () => setAcct(on ? null : st.id) }),
      h('div', { class: 'ac-top' },
        h('span', { class: 'ac-emo', 'aria-hidden': 'true' }, acctEmo(st.id)),
        h('span', { class: 'ac-name' }, acctName(st.id)),
        a ? h('span', { class: 'ac-cur' }, SYM[a.currency] || a.currency) : null),
      st.id !== '__none' ? h('i', { class: 'ac-chipset', 'aria-hidden': 'true' }) : null,
      h('div', { class: 'ac-amt' }, countEl(st.own, v => money(v, st.cur), 'ac-num')),
      h('div', { class: 'ac-sub' },
        st.cur !== b && st.value > 0 ? 'About ' + money(st.value, b) + ', ' : '',
        st.count + (st.count === 1 ? (isIn ? ' payment' : ' expense') : (isIn ? ' payments' : ' expenses'))),
      h('div', { class: 'ac-share' }, h('i', { style: { width: (total ? st.value / total * 100 : 0).toFixed(1) + '%' } })),
      h('div', { class: 'ac-foot' }, h('span', null, (total ? Math.round(st.value / total * 100) : 0) + '% of ' + (isIn ? 'income' : 'spending')), chip),
      sp ? h('div', { class: 'ac-spark' }, sp) : null,
      a ? h('div', { class: 'ac-bal' }, 'Balance now ', h('b', null, money(num(a.balance), a.currency))) : null);
    /* a gentle tilt that follows the mouse */
    if (finePointer() && !calmMotion()) {
      card.addEventListener('pointermove', e => { const rc = card.getBoundingClientRect(), x = (e.clientX - rc.left) / rc.width - .5, y = (e.clientY - rc.top) / rc.height - .5; card.style.setProperty('--rx', (-y * 7).toFixed(2) + 'deg'); card.style.setProperty('--ry', (x * 9).toFixed(2) + 'deg'); card.style.setProperty('--gx', ((x + .5) * 100).toFixed(0) + '%'); card.style.setProperty('--gy', ((y + .5) * 100).toFixed(0) + '%'); });
      card.addEventListener('pointerleave', () => { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); });
    }
    /* light up its colour in the charts below */
    const glow = on2 => wrap.querySelectorAll('.stk-seg, .mix-row, .legend2 .sw').forEach(el => el.classList.toggle('fade', on2 && el.dataset.acct !== st.id));
    card.addEventListener('pointerenter', () => glow(true));
    card.addEventListener('pointerleave', () => glow(false));
    return card;
  }));

  /* the split over time */
  const series = list.filter(st => st.value > 0);
  const bkAll = buckets(r.from, end, new Map());
  const parts = series.map(st => buckets(r.from, end, st.byDate).items.map(x => x.value));
  const partsOwn = series.map(st => buckets(r.from, end, st.byDateOwn).items.map(x => x.value));
  const items = bkAll.items.map((x, i) => ({ label: x.label, title: x.title, parts: parts.map(p => p[i] || 0),
    texts: series.map((st, k) => st.cur === b ? money(parts[k][i] || 0, b) : money(partsOwn[k][i] || 0, st.cur) + ' (' + money(parts[k][i] || 0, b) + ')') }));
  const over = series.length && items.length > 1 ? h('div', { class: 'panel' },
    h('div', { class: 'chart-key legend2' }, series.map(st => h('span', { class: 'sw', 'data-acct': st.id }, h('b', { style: { background: acctColor(st.id) } }), acctName(st.id)))),
    stackChart({ items, series: series.map(st => ({ id: st.id, name: acctName(st.id), color: acctColor(st.id) })), cur: b, label: (isIn ? 'Income' : 'Spending') + ' by account, ' + bkAll.unitTitle })) : null;

  /* what each account paid for */
  const catTot = new Map(); series.forEach(st => st.cats.forEach((v, c) => catTot.set(c, (catTot.get(c) || 0) + v)));
  const catOrder = [...catTot.entries()].sort((x, y) => y[1] - x[1]).map(x => x[0]);
  const catColor = c => { const i = catOrder.indexOf(c); return i < 7 ? SERIES[i] : 'var(--bar-muted)'; };
  const mix = series.length ? h('div', { class: 'panel acct-mix' }, series.map((st, i) => {
    const cs = [...st.catsOwn.entries()].sort((x, y) => y[1] - x[1]);
    const tot = st.own || 1, b = st.cur;
    return h('div', { class: 'mix-row', 'data-acct': st.id, style: { '--i': i } },
      h('div', { class: 'mix-head' }, h('span', { class: 'mix-dot', style: { background: acctColor(st.id) } }), h('span', { class: 'mix-name' }, acctEmo(st.id) + ' ' + acctName(st.id)), h('b', null, money(st.own, b))),
      h('div', { class: 'mix-bar' }, cs.map(([c, v]) => {
        const seg = h('i', { style: { width: (v / tot * 100).toFixed(2) + '%', background: catColor(c) }, tabindex: '0', 'aria-label': c + ' ' + money(v, b) });
        const show = () => { const rc = seg.getBoundingClientRect(); showTip(rc.left + rc.width / 2, rc.top, { title: acctName(st.id), rows: [{ color: catColor(c), value: money(v, b), label: (CAT_EMOJI[c] ? CAT_EMOJI[c] + ' ' : '') + c + ', ' + Math.round(v / tot * 100) + '%' }] }); setTipOwner({ hit: seg, mark: null, chart: null }); };
        seg.addEventListener('pointerenter', show); seg.addEventListener('focus', show);
        seg.addEventListener('pointerdown', e => { e.stopPropagation(); show(); });
        seg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideTip(); }); seg.addEventListener('blur', hideTip);
        return seg;
      })),
      h('div', { class: 'mix-top' }, cs.slice(0, 3).map(([c, v]) => h('span', null, h('i', { style: { background: catColor(c) } }), c + ' ' + money(v, b)))));
  })) : null;

  const note = (anAcct ? 'Showing only ' + acctName(anAcct) + '. ' + (finePointer() ? 'Click' : 'Tap') + ' it again to see all. '
    : (finePointer() ? 'Click' : 'Tap') + ' a card to see only that account across the whole page. ')
    + (stat.get('__none').value > 0 && !anAcct ? money(stat.get('__none').value, b) + ' was not linked to any account. ' : '')
    + 'Each card shows its own currency; the chart turns them all into ' + (SYM[b] || b) + ' so they stack.';
  const wrap = h('section', { class: 'section acct-sec' },
    h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, title), h('div', { class: 'section-note' }, note)),
      anAcct ? h('button', { class: 'btn btn-ghost sm', onclick: () => setAcct(null) }, 'All accounts') : null),
    cards,
    over || mix ? h('div', { class: 'grid-2 acct-grid' },
      over ? h('div', null, h('h3', { class: 'sub-title' }, (isIn ? 'Income' : 'Spending') + ' ' + bkAll.unitTitle), over) : null,
      mix ? h('div', null, h('h3', { class: 'sub-title' }, isIn ? 'What came into each' : 'What each one paid for'), mix) : null) : null);
  return wrap;
}

/* other files can read these values, but only change them through here */
export const setAnAcct = v => (anAcct = v);
