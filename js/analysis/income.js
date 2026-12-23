/* Income side of Analysis. */
import { h, s } from '../core/dom.js';
import { compact, money, signed } from '../core/format.js';
import { addMonths, dayTitle, daysBetween, fmtDay, monthBounds, monthLabel, monthShort, shiftDays, todayStr } from '../core/dates.js';
import { hideTip, setTipOwner, showTip } from '../ui/toast.js';
import { finePointer } from '../ui/sheet.js';
import { chart, countEl, niceStep, pairedChart } from '../ui/charts.js';
import { empty, section, sectionWith, seg, stat } from '../ui/components.js';
import { categoryRows, entryRow } from '../pages/expenses.js';
import { periodPhrase, previousRange, shortDate } from './range.js';
import { incomeRows, spendRows } from '../features/layers.js';
import { inBase, sumBase } from '../features/runway.js';
import { anDay, anLimit, anSort, catOn, filterText, matchAll, oneCat, setAnDay, setAnLimit, setAnSort, setFilter } from './filters.js';
import { openFilterSheet, renderAnalysis } from '../pages/analysis.js';
import { anReveal, donut, ringDeck } from './visuals.js';
import { accountsSection, acctName, anAcct } from './accounts.js';
import { openTrip, tripById, tripDates, tripDays, tripGroup, tripOf, tripState, tripStateText, tripSums } from '../pages/trips.js';

/* ── income ── */
export function incomeDashboard(root, { r, end, b, rows, all }) {
  const upto = rows.filter(e => e.date <= end);
  const income = sumBase(upto, b), spent = sumBase(spendRows(r.from, end), b), left = sumBase(all.filter(e => e.date <= end), b) - spent;
  const prevR = previousRange(r);
  const prevIncome = prevR ? sumBase(incomeRows(prevR.from, prevR.to).filter(matchAll), b) : null;
  const sources = categoryRows(upto, e => inBase(e, b));
  const totalIn = sumBase(all.filter(e => e.date <= end), b);
  const rate = totalIn > 0 ? left / totalIn * 100 : null;
  const nI = Math.max(0, daysBetween(r.from, end) + 1), totI = daysBetween(r.from, r.to) + 1;
  root.appendChild(h('section', { class: 'an-deck', 'aria-label': 'Summary' },
    h('div', { class: 'deck-main' },
      h('div', { class: 'hero-label' }, periodPhrase(r, 'Income') + (catOn() ? ' from ' + filterText() : '') + (anAcct ? ' into ' + acctName(String(anAcct)) : '')),
      h('div', { class: 'hero-nums' }, countEl(income, v => money(v, b))),
      h('div', { class: 'hero-sub' }, deltaChip(income, prevIncome, true), prevR ? h('span', null, 'compared with ' + prevR.label) : null),
      rate !== null ? h('div', { class: 'deck-verdict ' + (rate >= 20 ? 'cool' : rate >= 0 ? 'even' : 'hot') }, h('i', { 'aria-hidden': 'true' }),
        rate >= 0 ? 'You kept ' + Math.round(rate) + '% of what came in, ' + money(left, b) + '.' : 'You spent ' + money(-left, b) + ' more than came in.') : null),
    rate !== null ? h('div', { class: 'deck-ring' },
      ringDeck({ money: Math.max(0, rate / 100), time: totI ? nI / totI : 1, big: countEl(Math.max(0, Math.round(rate)), v => Math.round(v) + '%', 'ring-num'), small: 'kept', tone: 'good' }),
      h('div', { class: 'ring-key' },
        h('span', null, h('i', { class: 'k money good' }), 'Share of income not spent'),
        h('span', null, h('i', { class: 'k time' }), 'Time, ' + nI + ' of ' + totI + (totI === 1 ? ' day' : ' days')))) : null));
  root.appendChild(h('div', { class: 'stats four' },
    stat('Spent', money(spent, b), 'all spending in this period'),
    stat('Left over', h('span', { class: left >= 0 ? 'pos' : 'neg' }, signed(left, b)), left >= 0 ? 'all income minus spending' : 'you spent more than came in'),
    stat('Kept', rate === null ? '—' : Math.round(rate) + '%', rate === null ? 'no income in this period' : rate >= 0 ? 'of your income was not spent' : 'spending went over income'),
    stat('Biggest source', sources[0] ? sources[0].emoji + ' ' + sources[0].label : '—', sources[0] ? money(sources[0].value, b) + ', ' + Math.round(sources[0].value / (income || 1) * 100) + '%' : '')));
  const prevSrc = prevR ? new Map(categoryRows(incomeRows(prevR.from, prevR.to).filter(matchAll), e => inBase(e, b)).map(c => [c.key, c.value])) : null;
  root.appendChild(section('Where it came from', (prevR ? 'Arrows compare with ' + prevR.label + '. Green means more came in. ' : '') + (finePointer() ? 'Click' : 'Tap') + ' a source to see only that.',
    h('div', { class: 'panel' }, sources.length ? donut(sources, b, { prev: prevSrc, max: 8, upIsGood: true, centerLabel: 'All income', palette: ['var(--c3)', 'var(--c1)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)', 'var(--c2)'], onPick: x => x.key === '__rest' ? openFilterSheet('income') : setFilter(oneCat() === x.key ? [] : [x.key], []) }) : h('div', { class: 'empty' }, 'No income in this period.'))));
  { const ac = accountsSection({ r, end, b, type: 'income' }); if (ac) root.appendChild(ac); }
  const endYm = end.slice(0, 7), months = [];
  for (let i = 11; i >= 0; i--) {
    const ym = addMonths(endYm, -i), mb = monthBounds(ym);
    months.push({ label: monthShort(ym), title: monthLabel(ym) + (ym === todayStr().slice(0, 7) ? ', so far' : ''),
      a: sumBase(incomeRows(mb.first, mb.last).filter(matchAll), b), b: sumBase(spendRows(mb.first, mb.last), b) });
  }
  if (months.some(m => m.a > 0 || m.b > 0)) {
    const totA = months.reduce((x, m) => x + m.a, 0), totB = months.reduce((x, m) => x + m.b, 0), avgLeft = (totA - totB) / months.length;
    root.appendChild(section('In and out, month by month', 'The 12 months up to ' + monthLabel(endYm) + '. ' + (catOn() ? 'Income shows only your filter. ' : 'On average ' + (avgLeft >= 0 ? signed(avgLeft, b) + ' a month was left over.' : 'you spent ' + money(-avgLeft, b) + ' a month more than came in.')),
      h('div', { class: 'panel' },
        h('div', { class: 'chart-key legend2' },
          h('span', { class: 'sw' }, h('b', { style: { background: 'var(--c3)' } }), '💰 Income'),
          h('span', { class: 'sw' }, h('b', { style: { background: 'var(--c2)' } }), '💸 Spending')),
        pairedChart({ items: months, cur: b, aName: 'Income', bName: 'Spending', aColor: 'var(--c3)', bColor: 'var(--c2)', label: 'Income and spending by month' }))));
  }
  root.appendChild(entryList(rows, b, 'income'));
  anReveal(root);
}

/* each trip in the period: what it cost, before and during, per day, budget */
export function tripsInAnalysis(rows, b) {
  const by = new Map(), loose = [];
  rows.forEach(e => { const t = tripOf(e); if (t) { if (!by.has(t.id)) by.set(t.id, []); by.get(t.id).push(e); } else loose.push(e); });
  if (!by.size && !loose.length) return null;
  const cards = [...by.entries()].map(([id, list]) => {
    const t = tripById(id), sum = tripSums(t), here = sumBase(list, b);
    const days = tripDays(t), dur = sum.dur, perDay = dur / Math.max(1, tripState(t).k === 'now' ? tripState(t).day : days);
    const kinds = categoryRows(list.map(e => ({ ...e, category: tripGroup(e.subcategory), subcategory: null })), e => inBase(e, b));
    const pct = sum.budget ? Math.min(100, sum.total / sum.budget * 100) : null;
    return h('button', { class: 'trip-an', onclick: () => openTrip(t.id) },
      h('div', { class: 'trip-an-top' }, h('span', { class: 'trip-emo emo', 'aria-hidden': 'true' }, t.emoji || '🧳'),
        h('div', { class: 'trip-an-name' }, h('b', null, t.name), h('small', null, tripDates(t) + ', ' + days + (days === 1 ? ' day' : ' days'))),
        h('span', { class: 'chip sm ' + (tripState(t).k === 'now' ? 'accent' : 'neutral') }, tripStateText(t))),
      h('div', { class: 'trip-an-nums' },
        h('div', null, h('small', null, 'In this period'), h('b', null, money(here, b))),
        h('div', null, h('small', null, 'Whole trip'), h('b', null, money(sum.total, sum.b))),
        h('div', null, h('small', null, 'Booked before'), h('b', null, money(sum.pre, sum.b))),
        h('div', null, h('small', null, 'A day there'), h('b', null, sum.during.length ? money(perDay, sum.b) : '—'))),
      pct !== null ? h('div', { class: 'trip-bar' + (sum.total > sum.budget ? ' over' : '') }, h('i', { style: { width: pct + '%' } })) : null,
      h('div', { class: 'trip-an-foot' }, sum.budget ? (sum.total <= sum.budget ? money(sum.budget - sum.total, sum.b) + ' left of ' + money(sum.budget, sum.b) : money(sum.total - sum.budget, sum.b) + ' over budget') : 'No budget set',
        kinds[0] ? ' · most on ' + kinds[0].label + ' (' + Math.round(kinds[0].value / (here || 1) * 100) + '%)' : ''));
  });
  return section('Your trips', 'Every trip with spending in this period. Click one for its full page.',
    h('div', { class: 'trip-an-grid' }, cards,
      loose.length ? h('div', { class: 'trip-an loose' }, h('b', null, 'Not linked to a trip'), h('span', null, money(sumBase(loose, b), b) + ', ' + loose.length + (loose.length === 1 ? ' expense' : ' expenses'))) : null));
}

export function deltaChip(now, before, upIsGood) {
  if (before === null || before === undefined) return null;
  if (before <= 0) return now > 0 ? h('span', { class: 'chip neutral' }, 'nothing before') : null;
  const d = (now - before) / before * 100;
  if (Math.abs(d) < 1) return h('span', { class: 'chip neutral' }, 'about the same');
  return h('span', { class: 'chip ' + ((d > 0) === upIsGood ? 'good' : 'bad') }, (d > 0 ? '▲ ' : '▼ ') + Math.abs(d).toFixed(0) + '%');
}

/* every matching entry, newest or biggest first */
export function entryList(rows, b, type) {
  let list = anDay ? rows.filter(e => e.date === anDay) : rows;
  const val = e => { const v = inBase(e, b); return Number.isFinite(v) ? v : 0; };
  list = list.slice().sort(anSort === 'big' ? (x, y) => val(y) - val(x) : (x, y) => (y.date + (y.created_at || '')).localeCompare(x.date + (x.created_at || '')));
  const shown = list.slice(0, anLimit);
  const body = h('div', { class: 'list' });
  if (!list.length) body.appendChild(empty('🔍', 'Nothing here.'));
  else if (anSort === 'new' && !anDay) {
    let last = null;
    shown.forEach(e => {
      if (e.date !== last) {
        last = e.date;
        const day = list.filter(x => x.date === e.date);
        body.appendChild(h('div', { class: 'group-head' }, h('span', null, dayTitle(e.date)), h('span', { class: 'gtot' }, money(day.reduce((a, x) => a + val(x), 0), b))));
      }
      body.appendChild(entryRow(e));
    });
  } else shown.forEach(e => body.appendChild(entryRow(e)));
  if (list.length > shown.length) body.appendChild(h('button', { class: 'more-btn', onclick: () => { setAnLimit(anLimit + 50); renderAnalysis(); } }, 'Show ' + Math.min(50, list.length - shown.length) + ' more of ' + list.length));
  const total = list.reduce((a, e) => a + val(e), 0);
  const sec = sectionWith(type === 'income' ? 'Every payment' : 'Every expense',
    list.length + (list.length === 1 ? ' entry, ' : ' entries, ') + money(total, b) + (anDay ? ' on ' + fmtDay(anDay) : ''),
    h('div', { class: 'filter-line' },
      anDay ? h('button', { class: 'chip-x', onclick: () => { setAnDay(null); renderAnalysis(); } }, fmtDay(anDay), h('span', { 'aria-hidden': 'true' }, '✕')) : null,
      seg([['new', 'Newest'], ['big', 'Biggest']], anSort, v => { setAnSort(v); setAnLimit(30); renderAnalysis(); })),
    body);
  sec.id = 'anList';
  return sec;
}

/* running total this period against the period before, day by day */
export function paceSeries(r, end, prev, b) {
  const cum = (from, to, stop) => {
    const byD = new Map();
    spendRows(from, to).filter(matchAll).forEach(e => { const v = inBase(e, b); if (Number.isFinite(v)) byD.set(e.date, (byD.get(e.date) || 0) + v); });
    const out = []; let run = 0;
    for (let d = from; d <= stop; d = shiftDays(d, 1)) { run += byD.get(d) || 0; out.push(run); }
    return out;
  };
  return { now: cum(r.from, r.to, end), before: cum(prev.from, prev.to, prev.to) };
}
function paceChart({ now, before, from, prevFrom, cur, nowName, beforeName, height = 220 }) {
  return chart((W, H, box) => {
    const padL = 52, padR = 14, padT = 14, padB = 26;
    const iw = W - padL - padR, ih = H - padT - padB;
    const len = Math.max(now.length, before.length);
    const max = Math.max(1, ...now, ...before);
    const step = niceStep(max, 3), yMax = Math.ceil(max / step) * step;
    const x = i => padL + (len <= 1 ? iw / 2 : i / (len - 1) * iw);
    const y = v => padT + ih - v / yMax * ih;
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    for (let t = 0; t <= yMax + 1e-9; t += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), style: { stroke: t === 0 ? 'var(--axis)' : 'var(--grid)', strokeWidth: 1 } }));
      svg.appendChild(s('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t, cur)));
    }
    svg.appendChild(s('text', { x: padL, y: H - 7, 'text-anchor': 'start' }, 'Day 1'));
    svg.appendChild(s('text', { x: W - padR, y: H - 7, 'text-anchor': 'end' }, 'Day ' + len));
    const path = arr => arr.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
    if (before.length) svg.appendChild(s('path', { d: path(before), style: { fill: 'none', stroke: 'var(--muted)', strokeWidth: 2, strokeDasharray: '5 4', strokeLinejoin: 'round' } }));
    if (now.length) {
      svg.appendChild(s('path', { d: path(now) + `L${x(now.length - 1).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z`, style: { fill: 'var(--accent)', opacity: 0.12 } }));
      svg.appendChild(s('path', { d: path(now), style: { fill: 'none', stroke: 'var(--accent)', strokeWidth: 2.5, strokeLinejoin: 'round', strokeLinecap: 'round' } }));
      svg.appendChild(s('circle', { cx: x(now.length - 1), cy: y(now[now.length - 1]), r: 5, style: { fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 } }));
    }
    const cross = s('line', { y1: padT, y2: padT + ih, style: { stroke: 'var(--ink-2)', strokeWidth: 1, opacity: 0, pointerEvents: 'none' } });
    svg.appendChild(cross);
    const hit = s('rect', { x: padL - 10, y: padT, width: iw + 20, height: ih, class: 'hit' });
    const at = cx => Math.max(0, Math.min(len - 1, Math.round((cx - padL) / (iw || 1) * (len - 1))));
    const show = i => {
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.opacity = 1;
      const rr = svg.getBoundingClientRect();
      const rowsT = [];
      if (i < now.length) rowsT.push({ value: money(now[i], cur), label: nowName + ', by ' + shortDate(shiftDays(from, i)) });
      if (i < before.length) rowsT.push({ value: money(before[i], cur), label: beforeName + ', by ' + shortDate(shiftDays(prevFrom, i)) });
      showTip(rr.left + x(i), rr.top + y(Math.max(now[Math.min(i, now.length - 1)] || 0, before[Math.min(i, before.length - 1)] || 0)), { title: 'Day ' + (i + 1), rows: rowsT });
      setTipOwner({ hit, mark: null, chart: null });
    };
    const move = e => { const rr = svg.getBoundingClientRect(); show(at(e.clientX - rr.left)); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', e => { e.stopPropagation(); move(e); });
    hit.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { cross.style.opacity = 0; hideTip(); } });
    svg.appendChild(hit);
    return svg;
  }, height, 'Running total against the period before');
}
