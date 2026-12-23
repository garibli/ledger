/* Analysis page: contents, filters and the order of its parts. */
import { CAT_EMOJI, INTL_TICKERS, SUB_EMOJI, TECH_TICKERS, VIEWS } from '../core/config.js';
import { anMode, cache, range, setAnMode } from '../core/state.js';
import { $, clear, h } from '../core/dom.js';
import { money } from '../core/format.js';
import { fmtDate, todayStr } from '../core/dates.js';
import { save } from '../core/storage.js';
import { base, conv, lens, ratesReady } from '../core/rates.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { meter } from '../ui/charts.js';
import { currencyBar, empty, entriesPdfBtn, section, seg } from '../ui/components.js';
import { beginView } from '../core/nav.js';
import { buildHoldings, goldValue } from '../core/calc.js';
import { ENTRY_CURS, currencyBlock } from './expenses.js';
import { ratesCallout } from './net-worth.js';
import { RANGE_KINDS, ROLL_DAYS, currentRange, effTo, saveRange, stepRange } from '../analysis/range.js';
import { lensKeep, lensSwitch, outsideRows, outsideSection } from '../features/layers.js';
import { inBase } from '../features/runway.js';
import {
  SUBSEP, anQ, anQTimer, catOn, catTree, dropTerm, fState, filterItems, matchAll, searchTerms, setAnDay, setAnLimit,
  setAnQ, setAnQTimer, setFilter, subKey
} from '../analysis/filters.js';
import { spendDashboard } from '../analysis/spending.js';
import { incomeDashboard } from '../analysis/income.js';
import { calmMotion } from '../analysis/visuals.js';
import { acctEmo, acctName, anAcct, setAcct, setAnAcct } from '../analysis/accounts.js';
import { askSection } from '../ask/chat.js';

/* ── the page ── */
export function renderAnalysis() {
  const root = beginView('analysis');
  const b = base(), ready = ratesReady();
  const r = currentRange(), end = effTo(r);
  const isInc = anMode === 'income', type = isInc ? 'income' : 'expense';

  root.appendChild(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, VIEWS.analysis.emoji), VIEWS.analysis.title),
    h('div', { class: 'mode-switch an-mode' }, seg([['spend', '💸 Spending'], ['income', '💰 Income']], anMode, v => { setAnMode(v); save('ledger.anMode', v); setAnDay(null); setAnLimit(30); renderAnalysis(); }, { full: true }))));

  const toc = h('nav', { class: 'an-toc', 'aria-label': 'Contents' }); root.appendChild(toc);
  root.appendChild(timePicker(r));
  root.appendChild(h('div', { class: 'an-tools' }, filterBar(type), currencyBar(), entriesPdfBtn(() => ({ from: r.from, to: end, type, acct: anAcct }))));
  const aside = outsideRows(r.from, r.to).filter(e => e.type === type).length;
  root.appendChild(h('div', { class: 'lens-row' }, lensSwitch(),
    h('span', { class: 'lens-note' }, lens === 'all'
      ? 'Showing every payment, rent and big moves included.'
      : aside ? aside + (aside === 1 ? ' fixed cost or big move is' : ' fixed costs and big moves are') + ' kept aside, see below.' : 'Day to day ' + (isInc ? 'income' : 'spending') + '. Nothing big to keep aside here.')));

  const all = cache.entries.filter(e => e.type === type && e.date >= r.from && e.date <= r.to && lensKeep(e));
  const rows = all.filter(matchAll);
  root.appendChild(h('div', { class: 'caption an-caption' },
    fmtDate(r.from) + ' to ' + fmtDate(r.to) + ', ' + rows.length + (rows.length === 1 ? (isInc ? ' payment' : ' expense') : (isInc ? ' payments' : ' expenses')) +
    (catOn() || anQ || anAcct ? ' match your filter, out of ' + all.length : '')));

  if (!ready) {
    root.appendChild(ratesCallout());
    root.appendChild(separateSection(cache.entries.filter(e => e.date >= r.from && e.date <= r.to)));
    return fillToc(toc, root);
  }
  if (isInc) incomeDashboard(root, { r, end, b, rows, all });
  else spendDashboard(root, { r, end, b, rows, all });
  const ow = outsideSection(r, end, b);
  if (ow) root.appendChild(ow);

  root.appendChild(separateSection(cache.entries.filter(e => e.date >= r.from && e.date <= r.to && matchAll(e))));
  root.appendChild(portfolioChecks(b));
  root.appendChild(askSection());
  fillToc(toc, root);
}
/* the contents page on top: every part of this Analysis, in order. Press one to go there */
function fillToc(toc, root) {
  const parts = [];
  const deck = root.querySelector('.an-deck'); if (deck) parts.push(['Summary', deck]);
  root.querySelectorAll('.section-title').forEach(t => { const el = t.closest('section'); if (el && !parts.some(p => p[1] === el)) parts.push([t.textContent, el]); });
  if (parts.length < 2) return toc.remove();
  toc.append(h('div', { class: 'toc-head' }, h('b', null, 'Contents'), h('small', null, 'Pick a part to jump to it')),
    h('ol', { class: 'toc-list' }, parts.map(([name, el], i) => h('li', null, h('button', { type: 'button', onclick: () => {
      el.classList.add('rv-in');
      el.scrollIntoView({ behavior: calmMotion() ? 'auto' : 'smooth', block: 'start' });
      el.classList.remove('toc-hit'); void el.offsetWidth; el.classList.add('toc-hit');
    } }, h('span', { class: 'toc-n' }, String(i + 1)), h('span', { class: 'toc-t' }, name), h('span', { class: 'toc-dots', 'aria-hidden': 'true' }), h('span', { class: 'toc-go', 'aria-hidden': 'true' }, '↓'))))));
}

function timePicker(r) {
  const kinds = h('div', { class: 'scroller an-kinds', role: 'radiogroup', 'aria-label': 'Kind of period' }, RANGE_KINDS.map(([k, l]) =>
    h('button', { class: 'pill' + (range.kind === k ? ' on' : ''), role: 'radio', 'aria-checked': range.kind === k, onclick: () => {
      if (range.kind === k) return;
      if (k === 'custom' && !range.from) { range.from = r.from; range.to = effTo(r); }
      range.kind = k; range.anchor = null; saveRange();
    } }, l)));
  let row;
  if (['week', 'month', 'year'].includes(range.kind)) {
    const back = { week: 'This week', month: 'This month', year: 'This year' }[range.kind];
    row = h('div', { class: 'an-step' },
      h('button', { class: 'nav-btn', 'aria-label': 'Previous ' + range.kind, onclick: () => stepRange(-1) }, '‹'),
      h('div', { class: 'an-period', 'aria-live': 'polite' }, r.label),
      h('button', { class: 'nav-btn', 'aria-label': 'Next ' + range.kind, disabled: r.current || null, onclick: () => stepRange(1) }, '›'),
      !r.current ? h('button', { class: 'btn btn-soft sm', onclick: () => { range.anchor = null; saveRange(); } }, back) : null);
  } else if (range.kind === 'roll') {
    row = h('div', { class: 'an-step' }, h('div', { class: 'scroller', role: 'radiogroup', 'aria-label': 'How many days' }, ROLL_DAYS.map(n =>
      h('button', { class: 'pill' + ((range.days || 30) === n ? ' on' : ''), role: 'radio', 'aria-checked': (range.days || 30) === n, onclick: () => { range.days = n; saveRange(); } }, n === 365 ? '1 year' : n + ' days'))));
  } else if (range.kind === 'custom') {
    const f = h('input', { class: 'input', type: 'date', value: r.from, max: todayStr(), 'aria-label': 'From' });
    const t = h('input', { class: 'input', type: 'date', value: r.to, 'aria-label': 'To' });
    const apply = () => { if (!f.value || !t.value) return; range.from = f.value <= t.value ? f.value : t.value; range.to = f.value <= t.value ? t.value : f.value; saveRange(); };
    f.addEventListener('change', apply); t.addEventListener('change', apply);
    row = h('div', { class: 'an-step an-custom' }, h('label', null, h('span', { class: 'caption' }, 'From'), f), h('label', null, h('span', { class: 'caption' }, 'To'), t));
  } else row = h('div', { class: 'an-step' }, h('div', { class: 'an-period' }, 'Everything since ' + fmtDate(r.from)));
  return h('div', { class: 'an-time' }, kinds, row);
}

function filterBar(type) {
  const f = fState();
  const n = f.cats.length + f.subs.length;
  const search = h('input', { class: 'input an-search', id: 'anSearch', type: 'search', placeholder: '🔎 Search, e.g. lebara icloud', value: anQ, 'aria-label': 'Search notes and categories', autocomplete: 'off' });
  search.addEventListener('input', () => {
    clearTimeout(anQTimer);
    setAnQTimer(setTimeout(() => {
      setAnQ(search.value.trim()); setAnLimit(30);
      const pos = search.selectionStart;
      renderAnalysis();
      const s2 = $('anSearch'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch { /* fine */ } }
    }, 250));
  });
  const chips = filterItems().map(({ emoji, name, keys }) =>
    h('button', { class: 'chip-x', title: 'Remove this filter', onclick: () => setFilter(f.cats.filter(c => !keys.cats.includes(c)), f.subs.filter(x => !keys.subs.includes(x))) },
      h('span', { class: 'emo', 'aria-hidden': 'true' }, emoji), name, h('span', { 'aria-hidden': 'true' }, '✕')));
  return h('div', { class: 'an-filter' },
    h('div', { class: 'an-filter-row' },
      search,
      h('button', { class: 'btn ' + (n ? 'btn-soft' : 'btn-ghost') + ' sm an-cat-btn', onclick: () => openFilterSheet(type) }, '☰ Categories', n ? h('span', { class: 'm-count' }, String(n)) : null)),
    n || anQ || anAcct ? h('div', { class: 'an-chips' }, chips,
      anAcct ? h('button', { class: 'chip-x', title: 'Remove this filter', onclick: () => setAcct(null) }, h('span', { class: 'emo', 'aria-hidden': 'true' }, acctEmo(String(anAcct))), acctName(String(anAcct)), h('span', { 'aria-hidden': 'true' }, '✕')) : null,
      searchTerms().map(t => h('button', { class: 'chip-x', 'aria-label': 'Remove ' + t + ' from search', onclick: () => dropTerm(t) }, '“' + t + '”', h('span', { 'aria-hidden': 'true' }, '✕'))),
      h('button', { class: 'an-clear', onclick: () => { setAnQ(''); setAnAcct(null); save('ledger.anAcct', null); setFilter([], []); } }, 'Clear all')) : null);
}

export function openFilterSheet(type) {
  const f = fState(), cats = new Set(f.cats), subs = new Set(f.subs);
  const r = currentRange(), end = effTo(r), b = base();
  const tree = catTree(type);
  const inPeriod = cache.entries.filter(e => e.type === type && e.date >= r.from && e.date <= end);
  const tot = new Map(), subTot = new Map();
  inPeriod.forEach(e => {
    const v = inBase(e, b); if (!Number.isFinite(v)) return;
    const c = e.category || 'Other';
    tot.set(c, (tot.get(c) || 0) + v);
    if (e.subcategory) subTot.set(subKey(c, e.subcategory), (subTot.get(subKey(c, e.subcategory)) || 0) + v);
  });
  const order = [...tree.keys()].sort((x, y) => (tot.get(y) || 0) - (tot.get(x) || 0));
  const open = new Set([...subs].map(x => x.split(SUBSEP)[0]));
  const list = h('div', { class: 'ft-list' });
  const countEl2 = h('span');
  const paint = () => {
    clear(list);
    order.forEach(c => {
      const kids = [...tree.get(c)].sort((x, y) => (subTot.get(subKey(c, y)) || 0) - (subTot.get(subKey(c, x)) || 0));
      const all = cats.has(c), some = !all && kids.some(k => subs.has(subKey(c, k)));
      const box = h('input', { type: 'checkbox', checked: all || null, 'aria-label': c });
      box.indeterminate = some;
      box.addEventListener('change', () => {
        if (box.checked) { cats.add(c); kids.forEach(k => subs.delete(subKey(c, k))); } else cats.delete(c);
        paint();
      });
      const v = tot.get(c) || 0;
      list.appendChild(h('div', { class: 'ft-row' + (v ? '' : ' quiet') },
        h('label', { class: 'ft-main' }, box, h('span', { class: 'emo', 'aria-hidden': 'true' }, CAT_EMOJI[c] || '📦'), h('span', { class: 'ft-name' }, c), h('span', { class: 'ft-val' }, v ? money(v, b) : '')),
        kids.length ? h('button', { class: 'ft-open' + (open.has(c) ? ' on' : ''), 'aria-expanded': open.has(c), 'aria-label': 'Show kinds of ' + c, onclick: () => { open.has(c) ? open.delete(c) : open.add(c); paint(); } }, kids.length + ' ›') : null));
      if (kids.length && open.has(c)) list.appendChild(h('div', { class: 'ft-subs' }, kids.map(k => {
        const key = subKey(c, k), on = all || subs.has(key);
        const sb = h('input', { type: 'checkbox', checked: on || null, 'aria-label': k });
        sb.addEventListener('change', () => {
          if (all) { cats.delete(c); kids.forEach(x => { if (x !== k) subs.add(subKey(c, x)); }); }
          else if (sb.checked) { subs.add(key); if (kids.every(x => subs.has(subKey(c, x)))) { kids.forEach(x => subs.delete(subKey(c, x))); cats.add(c); } }
          else subs.delete(key);
          paint();
        });
        const sv = subTot.get(key) || 0;
        return h('label', { class: 'ft-sub' + (sv ? '' : ' quiet') }, sb, h('span', { class: 'emo', 'aria-hidden': 'true' }, SUB_EMOJI[k] || CAT_EMOJI[k] || '•'), h('span', { class: 'ft-name' }, k), h('span', { class: 'ft-val' }, sv ? money(sv, b) : ''));
      })));
    });
    const n = cats.size + subs.size;
    countEl2.textContent = n ? 'Show ' + n + (n === 1 ? ' filter' : ' filters') : 'Show everything';
  };
  paint();
  openSheet('Filter by category', h('div', null,
    h('div', { class: 'hint', style: { marginBottom: '12px' } }, 'Tick a category for all of it, or open it with › to pick its kinds. Amounts are for ' + r.label.replace(/^This/, 'this') + '.'),
    h('div', { class: 'filter-line', style: { marginBottom: '10px' } },
      h('button', { class: 'btn btn-ghost sm', onclick: () => { cats.clear(); subs.clear(); paint(); } }, 'Clear'),
      h('button', { class: 'btn btn-ghost sm', onclick: () => { order.forEach(c => { if (tot.get(c)) cats.add(c); }); subs.clear(); paint(); } }, 'Tick all with spending')),
    list),
    { footer: h('button', { class: 'btn btn-primary block', onclick: () => { closeSheet(); setFilter([...cats], [...subs]); } }, countEl2) });
}

function separateSection(rows) {
  const curs = ENTRY_CURS.filter(c => rows.some(e => (e.currency || 'GBP') === c));
  return section('Each currency on its own', 'Exactly as you entered it, with no conversion.',
    h('div', { class: 'panel' }, curs.length ? curs.map(c => currencyBlock(rows, c)) : empty('🗓️', 'Nothing logged in this period.')));
}
function portfolioChecks(b) {
  const { open } = buildHoldings();
  const priced = open.filter(x => x.value !== null);
  const total = priced.reduce((a, x) => a + x.value, 0);
  if (!priced.length || !total) return section('Portfolio checks', null, h('div', { class: 'list' }, empty('📈', 'Refresh prices on the Investments tab to see these.')));
  const intl = priced.filter(x => INTL_TICKERS.has(x.ticker)).reduce((a, x) => a + x.value, 0) / total * 100;
  const tech = priced.filter(x => TECH_TICKERS.has(x.ticker)).reduce((a, x) => a + x.value, 0) / total * 100;
  const big = priced.reduce((m, x) => x.value > m.value ? x : m, priced[0]);
  const gv = goldValue();
  const goldB = gv === null ? null : conv(gv.v, gv.cur, b);
  const invB = conv(total, 'USD', b);
  const goldShare = goldB !== null && Number.isFinite(goldB) && Number.isFinite(invB) && (goldB + invB) > 0 ? goldB / (goldB + invB) * 100 : null;
  const near = (v, t) => Math.abs(v - t) <= 5;
  return section('Portfolio checks', 'The few numbers worth watching as you add money each month.',
    h('div', { class: 'panel' },
      meter({ label: '🌍 Outside the US', value: intl, mark: 30, markLabel: 'target',
        chip: h('span', { class: 'chip ' + (near(intl, 30) ? 'good' : 'neutral') }, near(intl, 30) ? '✓ on target' : intl < 30 ? 'below target' : 'above target'),
        note: 'Aim for about 30%.' }),
      meter({ label: '💻 Dedicated tech funds', value: tech, mark: 20, markLabel: 'ceiling',
        chip: h('span', { class: 'chip ' + (tech <= 20 ? 'good' : 'bad') }, tech <= 20 ? '✓ under the ceiling' : '⚠ over the ceiling'),
        note: 'A tilt, not the core. Keep it under about 20%.' }),
      meter({ label: '🏔️ Largest holding', value: big.value / total * 100,
        chip: h('span', { class: 'chip neutral' }, big.ticker),
        note: 'Fine for a broad fund. Watch it for a single company.' }),
      goldShare !== null ? meter({ label: '💍 Gold vs investments', value: goldShare, mark: 20, markLabel: 'ceiling',
        chip: h('span', { class: 'chip ' + (goldShare <= 20 ? 'good' : 'bad') }, goldShare <= 20 ? '✓ under 20%' : '⚠ over 20%'),
        note: 'Gold sits still while funds grow. Keep it a side dish.' }) : null));
}
