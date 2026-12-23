/* Home page. */
import { PRIMARY, SUBCATS, ico } from '../core/config.js';
import { cache, range, setAnMode } from '../core/state.js';
import { clear, h, s } from '../core/dom.js';
import { money } from '../core/format.js';
import { addMonths, dateOf, monthBounds, monthLabel, monthShort, shiftDays, startOfWeek, todayStr } from '../core/dates.js';
import { save } from '../core/storage.js';
import { base, conv, lens, pageCurs, ratesReady, setBase } from '../core/rates.js';
import { countEl } from '../ui/charts.js';
import { empty, seg } from '../ui/components.js';
import { beginView, go, showView } from '../core/nav.js';
import { buildHoldings, goldValue, netWorthParts, pureGrams, snapTotalIn } from '../core/calc.js';
import { categoryRows, entryRow } from './expenses.js';
import { shortDate } from '../analysis/range.js';
import { allSpend, isEveryday, setLens, spendRows } from '../features/layers.js';
import { inBase, runwayCard, sumBase } from '../features/runway.js';
import { anFilter, fState } from '../analysis/filters.js';
import { renderAnalysis } from './analysis.js';
import { mDayTitle, mSort, missionRow } from './missions.js';
import { calItems, calRow } from './calendar.js';
import { tripBanner } from './trips.js';
import { openEntrySheet } from '../features/entry-sheet.js';
import { refreshButton } from '../features/markets.js';

/* ══════════════════════════ HOME ══════════════════════════ */
/* The first screen: this month in one cobalt card, the four numbers that matter,
   what is worth knowing, what is coming up, and the latest entries. */
export function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}
function cumByDay(from, to, b) {
  const by = new Map();
  spendRows(from, to).forEach(e => { const v = inBase(e, b); if (Number.isFinite(v)) by.set(e.date, (by.get(e.date) || 0) + v); });
  const out = []; let run = 0;
  for (let d = from; d <= to; d = shiftDays(d, 1)) { run += by.get(d) || 0; out.push(run); }
  return out;
}
/* the running total on the colour card, this month against last month.
   The lines stretch with the card; the dots and the guide are plain HTML so they stay round.
   Hover (or slide a finger) to read any day: what you spent that day and the total so far, for both months. */
function monthSpark({ now, before, days, from, prevFrom, b }) {
  const W = 320, H = 70, max = Math.max(1, ...now, ...before);
  const len = Math.max(days, before.length);
  const fx = i => (len <= 1 ? 0 : i / (len - 1));                // 0..1 across the card
  const fy = v => (H - 4 - v / max * (H - 10)) / H;               // 0..1 down the chart
  const path = arr => arr.map((v, i) => (i ? 'L' : 'M') + (fx(i) * W).toFixed(1) + ',' + (fy(v) * H).toFixed(1)).join('');
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'mc-spark', 'aria-hidden': 'true' });
  if (before.length) svg.appendChild(s('path', { d: path(before), class: 'mc-before' }));
  if (now.length) {
    svg.appendChild(s('path', { d: path(now) + `L${(fx(now.length - 1) * W).toFixed(1)},${H}L0,${H}Z`, class: 'mc-area' }));
    const line = s('path', { d: path(now), class: 'mc-now draw' });
    svg.appendChild(line);
    /* the line is stretched to the card, so measure it at its stretched size; once drawn, drop the dash so it can never be cut short */
    requestAnimationFrame(() => { try {
      const r = svg.getBoundingClientRect(), k = Math.max(r.width / W, r.height / H, 1);
      const L = Math.ceil(line.getTotalLength() * k) + 4;
      line.style.setProperty('--len', L); line.style.strokeDasharray = L;
      line.addEventListener('animationend', () => { line.style.strokeDasharray = 'none'; }, { once: true });
      setTimeout(() => { line.style.strokeDasharray = 'none'; }, 2500);
    } catch { /* hidden */ } });
  }
  const guide = h('i', { class: 'mc-guide' });
  const dotNow = h('i', { class: 'mc-pt pop' }), dotBefore = h('i', { class: 'mc-pt ghost' });
  const tip = h('div', { class: 'mc-tip', role: 'status', 'aria-live': 'polite' });
  const wrap = h('div', { class: 'mc-chart', tabindex: '0', role: 'img', 'aria-label': 'Running total this month against last month. Use the arrow keys to read each day.' }, svg, guide, dotBefore, dotNow, tip);
  const daily = arr => arr.map((v, i) => v - (i ? arr[i - 1] : 0));
  const dNow = daily(now), dBefore = daily(before);
  const place = (el, i, arr) => { if (i < arr.length) { el.style.left = fx(i) * 100 + '%'; el.style.top = fy(arr[i]) * 100 + '%'; el.hidden = false; } else el.hidden = true; };
  const rest = () => {
    wrap.classList.remove('reading'); tip.classList.remove('show'); dotBefore.hidden = true;
    if (now.length) place(dotNow, now.length - 1, now); else dotNow.hidden = true;
  };
  let cur = now.length - 1;
  const read = i => {
    cur = i = Math.max(0, Math.min(len - 1, i));
    wrap.classList.add('reading');
    guide.style.left = fx(i) * 100 + '%';
    place(dotNow, i, now); place(dotBefore, i, before);
    clear(tip);
    const dNowDate = shiftDays(from, i), dPrevDate = shiftDays(prevFrom, i);
    tip.appendChild(h('div', { class: 'mc-tip-title' }, 'Day ' + (i + 1)));
    if (i < now.length) tip.appendChild(h('div', { class: 'mc-tip-row' }, h('i', { class: 'k now' }),
      h('span', null, h('b', null, money(dNow[i], b)), ' on ' + dateOf(dNowDate).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })),
      h('small', null, money(now[i], b) + ' so far')));
    else if (i < days) tip.appendChild(h('div', { class: 'mc-tip-row' }, h('i', { class: 'k now' }), h('span', null, shortDate(dNowDate) + ' is still to come')));
    if (i < before.length) tip.appendChild(h('div', { class: 'mc-tip-row' }, h('i', { class: 'k before' }),
      h('span', null, h('b', null, money(dBefore[i], b)), ' on ' + dateOf(dPrevDate).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })),
      h('small', null, money(before[i], b) + ' by then')));
    if (i < now.length && i < before.length) {
      const g = now[i] - before[i];
      tip.appendChild(h('div', { class: 'mc-tip-gap' }, Math.abs(g) < 0.005 ? 'Level with last month' : money(Math.abs(g), b) + (g > 0 ? ' more' : ' less') + ' than last month by this day'));
    }
    tip.classList.add('show');
    /* keep the box inside the card */
    const wR = wrap.clientWidth, tw = tip.offsetWidth, x = fx(i) * wR;
    tip.style.left = Math.max(0, Math.min(wR - tw, x - tw / 2)) + 'px';
  };
  const at = e => { const r = wrap.getBoundingClientRect(); return Math.round((e.clientX - r.left) / (r.width || 1) * (len - 1)); };
  wrap.addEventListener('pointermove', e => read(at(e)));
  wrap.addEventListener('pointerdown', e => read(at(e)));
  wrap.addEventListener('pointerleave', rest);
  wrap.addEventListener('pointercancel', rest);
  wrap.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); read(cur + (e.key === 'ArrowRight' ? 1 : -1)); } if (e.key === 'Escape') rest(); });
  wrap.addEventListener('focus', () => read(cur));
  wrap.addEventListener('blur', rest);
  rest();
  return wrap;
}
export function renderHome() {
  const root = beginView('home');
  PRIMARY.home = { label: 'Add expense', onclick: () => openEntrySheet() };
  const b = base(), ready = ratesReady(), t = todayStr();
  const ym = t.slice(0, 7), mb = monthBounds(ym), pym = addMonths(ym, -1), pmb = monthBounds(pym);
  const dayN = Number(t.slice(8, 10)), dim = Number(mb.last.slice(8, 10));

  root.appendChild(h('div', { class: 'home-hello' },
    h('div', null, h('h1', { class: 'home-title' }, greeting()), h('div', { class: 'home-date' }, dateOf(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))),
    h('div', { class: 'home-cur' }, refreshButton(), seg([['GBP', '£'], ['AZN', '₼'], ['USD', '$']], b, setBase))));

  /* the cobalt card */
  const monthRows = spendRows(mb.first, t);
  const spent = sumBase(monthRows, b), today = sumBase(spendRows(t, t), b);
  const now = cumByDay(mb.first, t, b), before = cumByDay(pmb.first, pmb.last, b);
  const sameDay = before[Math.min(dayN, before.length) - 1] || 0;
  const gap = spent - sameDay;
  const proj = dayN ? spent / dayN * dim : 0;
  const lastMonth = before[before.length - 1] || 0;
  const asideMonth = ready ? sumBase(allSpend(mb.first, t).filter(e => !isEveryday(e)), b) : 0;
  const card = h('section', { class: 'month-card', 'aria-label': 'This month' },
    h('div', { class: 'mc-top' },
      h('div', { class: 'mc-label' }, (lens === 'all' ? 'Everything spent in ' : 'Spent in ') + dateOf(t).toLocaleDateString('en-GB', { month: 'long' })),
      h('button', { class: 'mc-link', onclick: () => { range.kind = 'month'; range.anchor = null; save('ledger.range', range); showView('analysis'); renderAnalysis(); } }, 'Analysis', ico('arrow'))),
    h('div', { class: 'mc-num-row' }, countEl(spent, v => money(v, b), 'mc-num')),
    h('div', { class: 'mc-chips' },
      h('span', { class: 'mc-chip' }, money(today, b) + ' today'),
      asideMonth > 0 ? h('button', { type: 'button', class: 'mc-chip mc-lens', title: lens === 'all' ? 'Show everyday spending only' : 'Include rent, monthly payments and big moves', onclick: () => setLens(lens === 'all' ? 'everyday' : 'all') },
        lens === 'all' ? '☕ Everyday only' : '+ ' + money(asideMonth, b) + ' fixed and big') : null,
      sameDay > 0 ? h('span', { class: 'mc-chip ' + (gap <= 0 ? 'up' : 'down') }, (gap <= 0 ? '▼ ' : '▲ ') + money(Math.abs(gap), b) + (gap <= 0 ? ' less' : ' more') + ' than this point in ' + monthShort(pym)) : null),
    now.length > 1 || before.length ? monthSpark({ now, before, days: dim, from: mb.first, prevFrom: pmb.first, b }) : null,
    h('div', { class: 'mc-foot' },
      h('div', { class: 'mc-proj' }, dayN > 2 ? 'On track for ' + money(proj, b) + ' by ' + dim + ' ' + dateOf(t).toLocaleDateString('en-GB', { month: 'short' }) + (lastMonth ? '. ' + monthShort(pym) + ' was ' + money(lastMonth, b) + '.' : '.') : 'A new month. Every entry counts from here.'),
      h('button', { class: 'btn mc-add', onclick: () => openEntrySheet() }, h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'), 'Add expense')),
    !ready ? h('div', { class: 'mc-proj' }, 'Only pounds are counted until you set your exchange rates.') : null);

  /* four numbers */
  /* each tile speaks the currency of its own page: Net worth, Investments and Gold keep theirs */
  const bNw = pageCurs().networth || b, bInv = pageCurs().invest || 'USD', bGold = pageCurs().gold || 'USD';
  const p = netWorthParts(bNw);
  const latest = cache.snapshots[0], lastTotal = latest ? snapTotalIn(latest, bNw) : null;
  const nwDiff = ready && lastTotal !== null ? p.total - lastTotal : null;
  const hold = buildHoldings().open.filter(x => x.value !== null);
  const invV = hold.reduce((a, x) => a + x.value, 0), invCost = hold.reduce((a, x) => a + x.netUsd, 0), invGain = invV - invCost;
  const gv = goldValue(), goldB = gv ? conv(gv.v, gv.cur, bGold) : null;
  const pure = cache.gold.reduce((a, i) => a + pureGrams(i), 0);
  const wkStart = startOfWeek(t), wk = sumBase(spendRows(wkStart, t), b);
  const pwk = sumBase(spendRows(shiftDays(wkStart, -7), shiftDays(t, -7)), b);
  const tile = (view, label, icon, value, note, tone) => h('button', { class: 'tile', onclick: () => go(view) },
    h('div', { class: 'tile-top' }, ico(icon), h('span', null, label)),
    h('div', { class: 'tile-val' }, value),
    note ? h('div', { class: 'tile-note' + (tone ? ' ' + tone : '') }, note) : null);
  const tiles = h('div', { class: 'tiles' },
    tile('networth', 'Net worth', 'bank', ready ? money(p.total, bNw) : 'Set rates', nwDiff !== null ? (nwDiff >= 0 ? '▲ ' : '▼ ') + money(Math.abs(nwDiff), bNw) + ' since ' + shortDate(latest.snap_date) : 'everything you own', nwDiff === null ? '' : nwDiff >= 0 ? 'pos' : 'neg'),
    tile('invest', 'Investments', 'trend', hold.length ? money(conv(invV, 'USD', bInv), bInv) : '—', hold.length ? (invGain >= 0 ? '▲ ' : '▼ ') + money(Math.abs(conv(invGain, 'USD', bInv)), bInv) + ' (' + (invCost ? Math.abs(invGain / invCost * 100).toFixed(1) : '0') + '%) all time' : 'refresh prices to see it', hold.length ? (invGain >= 0 ? 'pos' : 'neg') : ''),
    tile('gold', 'Gold', 'bars', goldB !== null && Number.isFinite(goldB) ? money(goldB, bGold) : cache.gold.length ? 'No price yet' : '—', cache.gold.length ? pure.toFixed(2) + ' g of pure gold' : 'nothing added yet'),
    tile('expenses', 'This week', 'wallet', money(wk, b), pwk > 0 ? (wk <= pwk ? '▼ ' : '▲ ') + money(Math.abs(wk - pwk), b) + ' against last week' : 'since Monday', pwk > 0 ? (wk <= pwk ? 'pos' : 'neg') : ''));

  /* worth knowing */
  const tips = homeInsights(b, monthRows, spent, sameDay, pym);
  const insights = h('section', { class: 'panel home-panel' },
    h('h2', { class: 'home-h' }, 'Worth knowing'),
    tips.length ? h('div', { class: 'insights' }, tips.map(x => h('button', { class: 'insight', onclick: x.onclick },
      h('span', { class: 'bubble emo', 'aria-hidden': 'true' }, x.emoji),
      h('span', { class: 'insight-text' }, h('b', null, x.title), h('span', null, x.sub)),
      ico('arrow')))) : h('div', { class: 'hint' }, 'Log a few expenses and this fills with things worth knowing about your money.'));

  /* coming up */
  const tb = tripBanner();
  const open = cache.missions.filter(m => m.status !== 'done' && m.due_date && m.due_date <= shiftDays(t, 2)).sort(mSort).slice(0, 4);
  const evSoon = calItems(t, shiftDays(t, 7));
  const evRows = [...evSoon.keys()].sort().flatMap(d => evSoon.get(d).filter(i => i.k === 'event').map(i => ({ d, i }))).slice(0, 4)
    .map(({ d, i }) => { const r = calRow(i); const sub = r.querySelector('.row-sub'); if (sub) sub.textContent = (d === t ? 'Today' : mDayTitle(d)) + ' · ' + sub.textContent; return r; });
  const upcoming = h('section', { class: 'panel home-panel' },
    h('div', { class: 'home-h-row' }, h('h2', { class: 'home-h' }, 'Coming up'), h('button', { class: 'btn btn-ghost sm', onclick: () => go('calendar') }, 'Calendar')),
    tb, open.length || evRows.length ? h('div', { class: 'list flat' }, open.map(missionRow), evRows) : h('div', { class: 'hint' }, 'Nothing in the next few days.'));

  /* latest entries */
  const recent = [...cache.entries].sort((x, y) => (y.date + (y.created_at || '')).localeCompare(x.date + (x.created_at || ''))).filter(e => e.date <= t).slice(0, 6);
  const latestList = h('section', { class: 'home-recent' },
    h('div', { class: 'home-h-row' }, h('h2', { class: 'home-h' }, 'Latest'), h('button', { class: 'btn btn-ghost sm', onclick: () => go('expenses') }, 'All expenses')),
    h('div', { class: 'list' }, recent.length ? recent.map(e => entryRow(e)) : empty('🧾', 'Nothing logged yet.', { label: 'Add your first expense', onclick: () => openEntrySheet() })));

  root.appendChild(h('div', { class: 'home-grid' },
    h('div', { class: 'home-main' }, card, runwayCard('home'), insights, latestList),
    h('div', { class: 'home-side' }, tiles, upcoming)));
}
function homeInsights(b, monthRows, spent, sameDay, pym) {
  const out = [];
  const t = todayStr();
  const toCat = cat => () => { setAnMode('spend'); save('ledger.anMode', 'spend'); range.kind = 'month'; range.anchor = null; save('ledger.range', range); fState(); anFilter.spend = { cats: cat ? [cat] : [], subs: [] }; save('ledger.anFilter', anFilter); showView('analysis'); renderAnalysis(); };
  const cats = categoryRows(monthRows, e => inBase(e, b));
  if (cats[0] && spent > 0) out.push({ emoji: cats[0].emoji, title: cats[0].label + ' is your biggest spend this month', sub: money(cats[0].value, b) + ', ' + Math.round(cats[0].value / spent * 100) + '% of everything. Tap to look inside it.', onclick: toCat(cats[0].key) });
  if (sameDay > 0) {
    const gap = spent - sameDay;
    out.push({ emoji: gap <= 0 ? '🌱' : '⚠️', title: gap <= 0 ? 'Calmer than last month' : 'Faster than last month', sub: 'You have spent ' + money(Math.abs(gap), b) + (gap <= 0 ? ' less' : ' more') + ' than by this day in ' + monthLabel(pym) + '.', onclick: toCat(null) });
  }
  const mp = allSpend(t.slice(0, 8) + '01', t).filter(e => e.category === 'Monthly Payments');
  if (mp.length) {
    const parts = SUBCATS['Monthly Payments'].map(k => [k, sumBase(mp.filter(e => e.subcategory === k), b)]).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    const list = parts.map(([k, v], i) => (i ? k === 'Credit' ? 'credit' : k : k) + ' ' + money(v, b)).join(', ');
    out.push({ emoji: '🔁', title: 'Monthly payments: ' + money(sumBase(mp, b), b), sub: (list ? list + '. ' : '') + 'These repeat, so they are the easiest to cut.', onclick: toCat('Monthly Payments') });
  }
  const days = Number(t.slice(8, 10)), spentDays = new Set(monthRows.map(e => e.date)).size, free = days - spentDays;
  if (days >= 5 && free > 0) out.push({ emoji: '✨', title: free + (free === 1 ? ' day' : ' days') + ' with no spending this month', sub: 'Out of ' + days + ' so far. Small streaks add up.', onclick: () => go('expenses') });
  return out.slice(0, 4);
}
