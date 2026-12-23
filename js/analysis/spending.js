/* Spending side of Analysis. */
import { CAT_EMOJI, SUB_EMOJI } from '../core/config.js';
import { range } from '../core/state.js';
import { $, h } from '../core/dom.js';
import { money } from '../core/format.js';
import { addMonths, daysBetween, monthBounds, monthShort, shiftDays, weekdayIndex } from '../core/dates.js';
import { save } from '../core/storage.js';
import { finePointer } from '../ui/sheet.js';
import { countEl, heatCalendar } from '../ui/charts.js';
import { catLabel, emojiFor, empty, section, sectionWith } from '../ui/components.js';
import { catTint, categoryRows } from '../pages/expenses.js';
import { buckets, periodPhrase, previousRange, shortDate } from './range.js';
import { spendRows } from '../features/layers.js';
import { inBase, sumBase } from '../features/runway.js';
import { anDay, anQ, catOn, filterText, matchAll, oneCat, setAnDay, setAnLimit, setAnQ, setFilter, subKey } from './filters.js';
import { openFilterSheet, renderAnalysis } from '../pages/analysis.js';
import { limitMonthsSection, limitSection } from '../features/daily-limit.js';
import { deltaChip, entryList, paceSeries, tripsInAnalysis } from './income.js';
import { anReveal, donut, flowChart, radar, ringDeck, spark, sparkStat } from './visuals.js';
import { accountsSection, acctName, anAcct, setAnAcct } from './accounts.js';
import { TRIP_TRANSPORT, tripGroup } from '../pages/trips.js';

/* ── spending ── */
export function spendDashboard(root, { r, end, b, rows, all }) {
  const upto = rows.filter(e => e.date <= end);
  const spent = sumBase(upto, b), everything = sumBase(all.filter(e => e.date <= end), b);
  const n = Math.max(0, daysBetween(r.from, end) + 1);
  const prevR = previousRange(r);
  const prevRows = prevR ? spendRows(prevR.from, prevR.to).filter(matchAll) : [];
  const prevSpent = prevR ? sumBase(prevRows, b) : null;
  const filtered = catOn() || !!anQ || !!anAcct;

  /* the deck: the big number, two rings, and four tiles that each carry a small trend */
  const delta = deltaChip(spent, prevSpent, false);
  const avgDay = n ? spent / n : 0;
  const prevN = prevR ? daysBetween(prevR.from, prevR.to) + 1 : 0;
  const vals = upto.map(e => ({ e, v: inBase(e, b) })).filter(x => Number.isFinite(x.v));
  const big = vals.reduce((m, x) => !m || x.v > m.v ? x : m, null);
  const daysWith = new Set(upto.map(e => e.date)).size;
  const fullPrevR = previousRange(r, true);
  const prevFull = fullPrevR ? sumBase(spendRows(fullPrevR.from, fullPrevR.to).filter(matchAll), b) : 0;
  const totalDays = daysBetween(r.from, r.to) + 1, tFrac = totalDays ? n / totalDays : 1;
  const mFrac = prevFull > 0 ? spent / prevFull : null;
  const tag = !fullPrevR ? '' : range.kind === 'month' ? monthShort(fullPrevR.from.slice(0, 7)) : (fullPrevR.short || fullPrevR.label);
  let verdict = null;
  if (mFrac !== null && r.current && tFrac < 1) verdict = mFrac > tFrac + .04 ? ['hot', 'Running ahead. You have used ' + Math.round(mFrac * 100) + '% of ' + tag + '’s total with ' + Math.round(tFrac * 100) + '% of the time gone.']
    : mFrac < tFrac - .04 ? ['cool', 'Running behind. Only ' + Math.round(mFrac * 100) + '% of ' + tag + '’s total with ' + Math.round(tFrac * 100) + '% of the time gone.'] : ['even', 'Right on the line with ' + tag + '.'];
  else if (mFrac !== null) verdict = [mFrac > 1.02 ? 'hot' : mFrac < .98 ? 'cool' : 'even', Math.round(mFrac * 100) + '% of what ' + tag + ' cost.'];
  root.appendChild(h('section', { class: 'an-deck', 'aria-label': 'Summary' },
    h('div', { class: 'deck-main' },
      h('div', { class: 'hero-label' }, periodPhrase(r) + (catOn() || anQ ? ' on ' + (catOn() ? filterText() : 'matches') : '') + (anAcct ? ' from ' + acctName(String(anAcct)) : '')),
      h('div', { class: 'hero-nums' }, countEl(spent, v => money(v, b))),
      h('div', { class: 'hero-sub' }, delta, prevR ? h('span', null, 'compared with ' + prevR.label) : null,
        filtered && everything > 0 ? h('span', { class: 'chip neutral' }, Math.round(spent / everything * 100) + '% of all spending') : null),
      verdict ? h('div', { class: 'deck-verdict ' + verdict[0] }, h('i', { 'aria-hidden': 'true' }), verdict[1]) : null),
    mFrac !== null ? h('div', { class: 'deck-ring' },
      ringDeck({ money: mFrac, time: tFrac, big: countEl(Math.round(mFrac * 100), v => Math.round(v) + '%', 'ring-num'), small: 'of ' + tag }),
      h('div', { class: 'ring-key' },
        h('span', null, h('i', { class: 'k money' }), 'Money against all of ' + fullPrevR?.label + ', ' + money(prevFull, b)),
        h('span', null, h('i', { class: 'k time' }), 'Time, ' + n + ' of ' + totalDays + (totalDays === 1 ? ' day' : ' days')))) : null));

  const byDay = new Map(), cntDay = new Map();
  upto.forEach(e => { const v = inBase(e, b); if (Number.isFinite(v)) { byDay.set(e.date, (byDay.get(e.date) || 0) + v); cntDay.set(e.date, (cntDay.get(e.date) || 0) + 1); } });
  const bkS = buckets(r.from, end, byDay), bkC = buckets(r.from, end, cntDay);
  const sLabels = bkS.items.map(x => x.title);
  const cum = []; bkS.items.reduce((a, x) => { cum.push(a + x.value); return a + x.value; }, 0);
  let fourth;
  if (range.kind === 'month' && r.current && n > 0) {
    const dim = Number(r.to.slice(8, 10)), proj = spent / n * dim;
    const pm = monthBounds(addMonths(r.from.slice(0, 7), -1)), last = sumBase(spendRows(pm.first, pm.last).filter(matchAll), b);
    fourth = sparkStat('On track for', money(proj, b), 'by ' + shortDate(r.to) + (last > 0 ? ', ' + monthShort(pm.first.slice(0, 7)) + ' was ' + money(last, b) : ' at this pace'),
      bkS.items.length > 1 ? spark(cum, { labels: sLabels.map(t => 'By ' + t), fmt: v => money(v, b) + ' so far', color: 'var(--c2)' }) : null);
  } else fourth = sparkStat('Days with spending', daysWith + ' of ' + n, n ? Math.round(daysWith / n * 100) + '% of days' : '',
    bkS.items.length > 1 ? spark(cum, { labels: sLabels.map(t => 'By ' + t), fmt: v => money(v, b) + ' so far', color: 'var(--c2)' }) : null);
  root.appendChild(h('div', { class: 'stats four fx-stats' },
    sparkStat('Per day', money(avgDay, b), prevR && prevN ? 'was ' + money(prevSpent / prevN, b) : 'over ' + n + (n === 1 ? ' day' : ' days'),
      bkS.items.length > 1 ? spark(bkS.items.map(x => x.value), { labels: sLabels, fmt: v => money(v, b) }) : null),
    sparkStat('Expenses', String(upto.length), upto.length ? money(spent / upto.length, b) + ' on average' : 'none',
      bkC.items.length > 1 ? spark(bkC.items.map(x => x.value), { labels: bkC.items.map(x => x.title), fmt: v => v + (v === 1 ? ' expense' : ' expenses'), kind: 'bars', color: 'var(--c3)' }) : null),
    sparkStat('Biggest one', big ? money(big.v, b) : '—', big ? (big.e.description || big.e.category) + ', ' + shortDate(big.e.date) : '',
      vals.length > 2 ? spark([...vals].sort((x, y) => y.v - x.v).slice(0, 12).map(x => x.v), { labels: [...vals].sort((x, y) => y.v - x.v).slice(0, 12).map(x => (x.e.description || x.e.category) + ', ' + shortDate(x.e.date)), fmt: v => money(v, b), kind: 'bars', color: 'var(--c4)' }) : null),
    fourth));
  { const ls = limitSection({ r, end, b }); if (ls) root.appendChild(ls); }

  if (!upto.length && !rows.length) {
    root.appendChild(h('div', { class: 'list' }, empty('🔍', filtered ? 'Nothing matches your filter in this period.' : 'Nothing spent in this period.', filtered ? { label: 'Clear filters', onclick: () => { setAnQ(''); setAnAcct(null); save('ledger.anAcct', null); setFilter([], []); } } : null)));
    return;
  }

  /* the pace against last time */
  const byDate = new Map();
  upto.forEach(e => { const v = inBase(e, b); if (Number.isFinite(v)) byDate.set(e.date, (byDate.get(e.date) || 0) + v); });
  const fullPrev = previousRange(r, true);
  if (fullPrev && range.kind !== 'all' && daysBetween(r.from, r.to) >= 4) {
    const pace = paceSeries(r, end, fullPrev, b);
    if (pace.now.length > 1 || pace.before.some(v => v > 0)) {
      const i = pace.now.length - 1, gap = pace.now[i] - (pace.before[Math.min(i, pace.before.length - 1)] || 0);
      const tagP = fullPrev.short || fullPrev.label;
      const lead = r.current && end < r.to ? 'So far you are ' : 'You ended ';
      root.appendChild(section('Pace', Math.abs(gap) < 0.5 ? lead + 'level with the same point in ' + tagP + '.' : lead + money(Math.abs(gap), b) + (gap > 0 ? ' above ' : ' below ') + 'where you were at the same point in ' + tagP + '. Red shading means ahead of last time, green means behind.',
        h('div', { class: 'panel' },
          h('div', { class: 'chart-key legend2' },
            h('span', { class: 'sw' }, h('b', { style: { background: 'var(--accent)' } }), r.label),
            h('span', { class: 'sw' }, h('b', { class: 'dash' }), fullPrev.label)),
          flowChart({ now: pace.now, before: pace.before, from: r.from, prevFrom: fullPrev.from, cur: b, nowName: r.label, beforeName: fullPrev.label }))));
    }
  }

  /* where it went, click to zoom into a category */
  const one = oneCat();
  const twoA = h('div', { class: 'grid-2 even' });
  let bars;
  if (one === 'Trip') {
    const tr = list => list.map(e => ({ ...e, category: tripGroup(e.subcategory), subcategory: TRIP_TRANSPORT.includes(e.subcategory) ? e.subcategory : null }));
    const kinds = categoryRows(tr(upto), e => inBase(e, b));
    const prevK = prevR ? new Map(categoryRows(tr(prevRows), e => inBase(e, b)).map(c => [c.key, c.value])) : null;
    const pickKind = x => {
      if (x.key === '__rest') return openFilterSheet('expense');
      const keys = x.key === 'Transport' ? ['Transport', ...TRIP_TRANSPORT] : [x.key];
      setFilter([], keys.map(k => subKey('Trip', k)));
    };
    bars = sectionWith('Trip spending by kind', 'Click a kind to see only that.', h('button', { class: 'btn btn-ghost sm', onclick: () => setFilter([], []) }, '‹ All categories'),
      h('div', { class: 'panel' }, donut(kinds, b, { prev: prevK, max: 8, onPick: pickKind, centerLabel: 'All trip spending' })));
  } else if (one) {
    const subRows = categoryRows(upto.map(e => ({ ...e, category: e.subcategory || 'No kind given', subcategory: null })), e => inBase(e, b))
      .map(x => ({ ...x, emoji: SUB_EMOJI[x.key] || CAT_EMOJI[x.key] || CAT_EMOJI[one] || '📦' }));
    const prevSub = prevR ? new Map(categoryRows(prevRows.map(e => ({ ...e, category: e.subcategory || 'No kind given', subcategory: null })), e => inBase(e, b)).map(c => [c.key, c.value])) : null;
    bars = sectionWith('Inside ' + one, 'Click a kind to see only that.', h('button', { class: 'btn btn-ghost sm', onclick: () => setFilter([], []) }, '‹ All categories'),
      h('div', { class: 'panel' }, donut(subRows, b, { prev: prevSub, max: 8, centerLabel: 'All of ' + one, onPick: x => x.key === 'No kind given' || x.key === '__rest' ? null : setFilter([], [subKey(one, x.key)]) })));
  } else {
    const cats = categoryRows(upto, e => inBase(e, b));
    const prevCats = prevR ? new Map(categoryRows(prevRows, e => inBase(e, b)).map(c => [c.key, c.value])) : null;
    bars = section('Where it went', (prevR ? 'Arrows compare with ' + prevR.label + '. ' : '') + (finePointer() ? 'Click' : 'Tap') + ' a category to look inside it.',
      h('div', { class: 'panel' }, donut(cats, b, { prev: prevCats, max: 8, centerLabel: 'All spending', onPick: x => x.key === '__rest' ? openFilterSheet('expense') : setFilter([x.key], []) })));
  }
  bars.style.margin = 0;
  twoA.appendChild(bars);
  /* biggest expenses */
  const top = vals.sort((x, y) => y.v - x.v).slice(0, 8);
  twoA.appendChild(h('section', { class: 'section', style: { margin: 0 } },
    h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, 'Biggest expenses'), h('div', { class: 'section-note' }, 'The ' + top.length + ' largest in this period.'))),
    h('div', { class: 'list' }, top.map((x, i) => h('div', { class: 'row no-del top-row' },
      h('span', { class: 'top-rank' }, String(i + 1)),
      h('div', { class: 'bubble emo', 'aria-hidden': 'true', style: { '--tint': catTint(x.e) } }, emojiFor(x.e)),
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, x.e.description || x.e.category), h('div', { class: 'row-sub' }, shortDate(x.e.date) + ', ' + catLabel(x.e))),
      h('div', { class: 'amt' }, money(x.v, b)))))));
  root.appendChild(h('div', { class: 'section' }, twoA));
  { const ac = accountsSection({ r, end, b, type: 'expense' }); if (ac) root.appendChild(ac); }
  if (one === 'Trip') { const ts = tripsInAnalysis(upto, b); if (ts) root.appendChild(ts); }

  /* habits: weekday and calendar */
  const twoB = h('div', { class: 'grid-2 even' });
  const wkSum = [0, 0, 0, 0, 0, 0, 0], wkCount = [0, 0, 0, 0, 0, 0, 0];
  for (let d = r.from; d <= end; d = shiftDays(d, 1)) { const i = weekdayIndex(d); wkCount[i]++; wkSum[i] += byDate.get(d) || 0; }
  const wkAvg = wkSum.map((v, i) => wkCount[i] ? v / wkCount[i] : 0), wkMax = Math.max(...wkAvg);
  if (n >= 7 && wkMax > 0) {
    const topD = wkAvg.indexOf(wkMax);
    const wkEnd = (wkAvg[5] + wkAvg[6]) / 2, wkDay = wkAvg.slice(0, 5).reduce((a, v) => a + v, 0) / 5;
    twoB.appendChild(h('section', { class: 'section', style: { margin: 0 } },
      h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, 'By day of the week'),
        h('div', { class: 'section-note' }, 'Most on ' + ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][topD] + ', about ' + money(wkMax, b) + '. ' +
          (wkDay > 0 ? 'Weekend days cost ' + (wkEnd >= wkDay ? Math.round((wkEnd / wkDay - 1) * 100) + '% more' : Math.round((1 - wkEnd / wkDay) * 100) + '% less') + ' than weekdays.' : '')))),
      h('div', { class: 'panel' }, radar(wkAvg, b, { counts: wkCount }))));
  }
  if (daysBetween(r.from, r.to) + 1 <= 92 && end >= r.from) {
    twoB.appendChild(h('section', { class: 'section', style: { margin: 0 } },
      h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, 'Calendar'), h('div', { class: 'section-note' }, 'Darker days cost more. ' + (finePointer() ? 'Click' : 'Tap twice on') + ' a day to see it.'))),
      h('div', { class: 'panel' }, heatCalendar(r.from, r.to, end, byDate, b, d => { setAnDay(d); setAnLimit(30); renderAnalysis(); $('anList')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, anDay))));
  }
  if (twoB.childNodes.length) root.appendChild(h('div', { class: 'section' }, twoB));

  { const lm = limitMonthsSection({ end, b }); if (lm) root.appendChild(lm); }

  root.appendChild(entryList(rows, b, 'expense'));
  anReveal(root);
}
