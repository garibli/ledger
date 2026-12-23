/* What Ask FD is allowed to read. */
import { INTL_TICKERS, SYM, TECH_TICKERS, VIEWS } from '../core/config.js';
import { anMode, cache, goldSpot, rates, ui } from '../core/state.js';
import { num } from '../core/format.js';
import { addMonths, daysBetween, monthBounds, shiftDays, todayStr } from '../core/dates.js';
import { base, conv, dLimit, lens, limitOn, ratesReady, tryPerUsd } from '../core/rates.js';
import { buildHoldings, goldValue, netWorthParts, pieceValue, pureGrams, snapTotalIn } from '../core/calc.js';
import { currentRange } from '../analysis/range.js';
import { bigLine, everydaySpend, layerOf } from '../features/layers.js';
import { inBase, runwayData, runwayWords, sumBase } from '../features/runway.js';
import { limitPerDay } from '../features/daily-limit.js';
import { calItems } from '../pages/calendar.js';

/* ══════════════════════════ Ask FD: what the assistant gets to read ══════════════════════════
   The app does every sum here, exactly, and hands Gemini the results as short tables.
   Gemini only reads and explains them, so its numbers match the screen. */
export function aiContext() {
  const b = base(), ok = ratesReady(), t = todayStr(), L = [];
  const r2 = v => Number.isFinite(v) ? (Math.round(v * 100) / 100).toString() : '?';
  const inB = (v, c) => { const x = conv(v, c, b); return Number.isFinite(x) ? r2(x) : '?'; };
  const csv = (head, rows) => [head.join(','), ...rows.map(r => r.map(v => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(','))].join('\n');
  const view = VIEWS[ui.view]?.title || ui.view;

  L.push('# About', 'Today: ' + t + ' (' + new Date().toLocaleDateString('en-GB', { weekday: 'long' }) + ')', 'Main currency for sums: ' + b + ' (' + SYM[b] + ')',
    ok ? 'Exchange rates in the app: £1 = ₼' + r2(rates.gbpAzn) + ', $1 = ₼' + r2(rates.usdAzn) + ', so £1 = $' + r2(rates.gbpAzn / rates.usdAzn) + (rates.eurAzn ? ', €1 = ₼' + r2(rates.eurAzn) : '') + (tryPerUsd() ? ', $1 = ₺' + r2(tryPerUsd()) : '') : 'Exchange rates are not set, so some sums are missing (?)',
    'The owner is looking at the ' + view + ' page right now.');
  if (ui.view === 'analysis') { const r = currentRange(); L.push('Analysis period on screen: ' + r.label + ' (' + r.from + ' to ' + r.to + '), showing ' + (anMode === 'income' ? 'income' : 'spending') + '.'); }

  /* daily limit */
  if (limitOn() && ok) {
    const lim = limitPerDay(b), ym = t.slice(0, 7), mb = monthBounds(ym), n = daysBetween(mb.first, t) + 1, spent = sumBase(everydaySpend(mb.first, t), b);
    L.push('', '# Daily limit', 'Limit: ' + r2(lim) + ' ' + b + ' a day (set as ' + dLimit.amount + ' ' + dLimit.cur + ').',
      'This month so far: ' + n + ' days, allowed ' + r2(lim * n) + ', spent ' + r2(spent) + ', ' + (lim * n - spent >= 0 ? 'under by ' + r2(lim * n - spent) : 'over by ' + r2(spent - lim * n)) + '.');
    if (dLimit.planAmt && dLimit.planEnd) L.push('Plan: ' + dLimit.planAmt + ' ' + dLimit.cur + ' has to last until ' + dLimit.planEnd + '.');
  }

  /* spending and income, month by month */
  const exp = cache.entries.filter(e => e.type === 'expense'), inc = cache.entries.filter(e => e.type === 'income');
  if (cache.entries.length && ok) {
    const months = []; for (let i = 11; i >= 0; i--) months.push(addMonths(t.slice(0, 7), -i));
    const cats = [...new Set(exp.map(e => e.category || 'Other'))];
    const byMC = {}; exp.forEach(e => { const ym = e.date.slice(0, 7); if (!months.includes(ym)) return; const v = inBase(e, b); if (!Number.isFinite(v)) return; const k = ym + '|' + (e.category || 'Other'); byMC[k] = (byMC[k] || 0) + v; });
    const incM = {}; inc.forEach(e => { const ym = e.date.slice(0, 7); const v = inBase(e, b); if (Number.isFinite(v)) incM[ym] = (incM[ym] || 0) + v; });
    L.push('', '# Spending by month and category (' + b + '), last 12 months. The current month is not finished.',
      csv(['month', 'total', 'income', ...cats], months.map(ym => { const tot = cats.reduce((a, c) => a + (byMC[ym + '|' + c] || 0), 0); return [ym, r2(tot), r2(incM[ym] || 0), ...cats.map(c => r2(byMC[ym + '|' + c] || 0))]; })));
    const subs = {}; exp.filter(e => e.subcategory && e.date >= addMonths(t.slice(0, 7), -11) + '-01').forEach(e => { const k = e.category + ' > ' + e.subcategory; const v = inBase(e, b); if (Number.isFinite(v)) subs[k] = (subs[k] || 0) + v; });
    if (Object.keys(subs).length) L.push('', '# Sub kinds, last 12 months (' + b + ')', csv(['kind', 'total'], Object.entries(subs).sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, r2(v)])));
    const first = cache.entries.map(e => e.date).sort()[0];
    L.push('', 'All time: ' + exp.length + ' expenses totalling ' + r2(sumBase(exp, b)) + ' ' + b + ', ' + inc.length + ' income payments totalling ' + r2(sumBase(inc, b)) + ' ' + b + '. First entry ' + first + '.');
  }
  /* every entry of the last 120 days, as typed */
  const since = shiftDays(t, -120), recent = cache.entries.filter(e => e.date >= since).slice(0, 700);
  if (recent.length) {
    const acct = id => cache.accounts.find(a => String(a.id) === String(id))?.name || '';
    const trip = id => cache.trips.find(x => x.id === id)?.name || '';
    L.push('', '# Entries in the last 120 days (newest first). amount is in the entry\'s own currency; in_' + b + ' is converted.',
      csv(['date', 'type', 'amount', 'currency', 'in_' + b, 'category', 'sub', 'note', 'account', 'trip', 'layer'],
        recent.map(e => [e.date, e.type, r2(num(e.amount)), e.currency || 'GBP', ok ? inB(num(e.amount), e.currency || 'GBP') : '', e.category || '', e.subcategory || '', (e.description || '').slice(0, 80), e.account_id ? acct(e.account_id) : '', e.trip_id ? trip(e.trip_id) : '', layerOf(e)])));
  }
  L.push('', '# Three layers', 'Every entry has a layer: everyday (day to day spending), fixed (Housing) or big (a rare large move, ' + (ok ? 'at least ' + r2(bigLine(b)) + ' ' + b : 'ten times the daily limit') + '). The daily limit and everyday numbers only count everyday entries. Balances and net worth count everything.',
    'The Analysis and Home switch is set to: ' + (lens === 'all' ? 'Everything' : 'Everyday only') + '.');
  const R = runwayData(b);
  if (R && R.end) L.push('', '# Runway (a budget to an end date, set by the owner)', 'Money for the plan: ' + r2(R.total) + ' ' + b + ' (ticked accounts ' + r2(R.fromAccts) + (R.adj.length ? '; added by hand: ' + R.adj.map(x => x.name + ' ' + r2(x.v)).join(', ') : '') + '). Runway never subtracts expenses or calendar items by itself.',
    runwayWords(R));
  /* the calendar: what is coming up */
  const soonCal = calItems(todayStr(), shiftDays(todayStr(), 60));
  const calLines = [...soonCal.keys()].sort().flatMap(d => soonCal.get(d).filter(i => i.k !== 'entry').map(i => {
    const ev = i.k === 'event' ? i.ref : null;
    return [d, i.time || '', i.k === 'mission' ? 'mission' + (i.done ? ' (done)' : '') : i.k === 'trip' ? 'trip' : ev.kind, i.title.slice(0, 80), ev && ev.kind === 'money' ? (ev.flow === 'in' ? '+' : '-') + r2(num(ev.amount)) + ' ' + (ev.currency || 'GBP') : '', ev && ev.repeat ? ev.repeat : ''];
  })).slice(0, 80);
  if (calLines.length) L.push('', '# Calendar, next 60 days (today is ' + todayStr() + ')', csv(['date', 'time', 'kind', 'title', 'money', 'repeats'], calLines));

  /* accounts and net worth */
  if (cache.accounts.length) L.push('', '# Accounts (cash and bank)', csv(['name', 'kind', 'balance', 'currency', 'in_' + b], cache.accounts.map(a => [a.name, a.kind, r2(num(a.balance)), a.currency, ok ? inB(num(a.balance), a.currency) : ''])));
  if (ok) {
    const nw = netWorthParts(b);
    L.push('', '# Net worth now (' + b + ')', 'Investments ' + r2(nw.investments) + ', gold ' + r2(nw.gold) + ', cash and bank ' + r2(nw.cash) + ', total ' + r2(nw.total) + '.');
    if (cache.snapshots.length) L.push('Saved snapshots:', csv(['date', 'total_' + b], cache.snapshots.slice(0, 12).map(s => [s.snap_date, r2(snapTotalIn(s, b))])));
  }

  /* investments */
  const { open, closed } = buildHoldings();
  if (open.length || closed.length) {
    const priced = open.filter(x => x.value !== null), tot = priced.reduce((a, x) => a + x.value, 0);
    L.push('', '# Investments (US dollars). Prices last refreshed in the app: ' + (cache.priceStamp ? cache.priceStamp.slice(0, 16).replace('T', ' ') : 'never') + '. Bought through ABB, commission 0.40% ($1 min, $100 max).',
      csv(['ticker', 'shares', 'avg_cost', 'price_now', 'value', 'cost_basis', 'gain', 'gain_pct', 'weight_pct', 'type'],
        open.map(x => [x.ticker, +x.shares.toFixed(6), r2(x.avg), x.price ?? '', x.value === null ? '' : r2(x.value), r2(x.netUsd), x.gain === null ? '' : r2(x.gain), x.gain === null || !x.netUsd ? '' : r2(x.gain / x.netUsd * 100), x.value === null || !tot ? '' : r2(x.value / tot * 100), INTL_TICKERS.has(x.ticker) ? 'outside US' : TECH_TICKERS.has(x.ticker) ? 'tech fund' : ''])));
    if (tot) {
      const cost = priced.reduce((a, x) => a + x.netUsd, 0);
      const intl = priced.filter(x => INTL_TICKERS.has(x.ticker)).reduce((a, x) => a + x.value, 0) / tot * 100;
      const tech = priced.filter(x => TECH_TICKERS.has(x.ticker)).reduce((a, x) => a + x.value, 0) / tot * 100;
      L.push('Total value $' + r2(tot) + ' (' + (ok ? inB(tot, 'USD') + ' ' + b : '') + '), cost $' + r2(cost) + ', gain $' + r2(tot - cost) + ' (' + r2((tot - cost) / cost * 100) + '%).',
        'Portfolio checks: outside the US ' + r2(intl) + '% (target about 30%), dedicated tech funds ' + r2(tech) + '% (ceiling about 20%).');
    }
    if (closed.length) L.push('Closed positions (fully sold), net result in $ (negative means profit taken out): ' + closed.map(x => x.ticker + ' ' + r2(-x.netUsd)).join(', '));
    L.push('', 'All trades:', csv(['date', 'ticker', 'side', 'shares', 'price', 'commission'], cache.trades.slice(0, 200).map(x => [x.trade_date, x.ticker, x.side, num(x.quantity), num(x.price_per_share), num(x.commission)])));
  }
  if (cache.thesis.length) L.push('', '# Why the owner holds each one (their notes)', cache.thesis.map(x => '- ' + x.ticker + (x.company ? ' (' + x.company + ')' : '') + (x.next_earnings ? ', next earnings ' + x.next_earnings : '') + (x.why ? ': ' + String(x.why).slice(0, 300) : '')).join('\n'));

  /* gold */
  if (cache.gold.length) {
    const gv = goldValue(), pure = cache.gold.reduce((a, i) => a + pureGrams(i), 0), gross = cache.gold.reduce((a, i) => a + num(i.grams), 0);
    L.push('', '# Gold (owned for pleasure as much as return)',
      csv(['name', 'bought', 'grams', 'karat', 'pure_grams', 'paid', 'currency', 'gift', 'value_now', 'value_currency'],
        cache.gold.map(i => { const pv = pieceValue(i); return [i.item_name, i.buy_date, num(i.grams), i.karat, r2(pureGrams(i)), r2(num(i.paid)), i.currency, i.is_gift ? 'yes' : '', pv ? r2(pv.v) : '', pv ? pv.cur : '']; })),
      'Total ' + r2(gross) + ' g on the scale, ' + r2(pure) + ' g pure.' + (gv ? ' Worth about ' + r2(gv.v) + ' ' + gv.cur + (ok && gv.cur !== b ? ' (' + inB(gv.v, gv.cur) + ' ' + b + ')' : '') + ', priced from ' + (gv.src === 'table' ? 'the Turkish jeweller buy prices' : 'the world gold price') + '.' : ' No live gold price loaded.'),
      goldSpot.price ? 'World gold price in the app: ' + r2(num(goldSpot.price)) + ' ' + goldSpot.cur + ' per gram of pure gold.' : '');
  }

  /* trips */
  if (cache.trips.length && ok) {
    L.push('', '# Trips', csv(['name', 'from', 'to', 'budget', 'budget_currency', 'spent_' + b], cache.trips.map(x => [x.name, x.start_date, x.end_date, x.budget ?? '', x.currency || '', r2(sumBase(cache.entries.filter(e => e.trip_id === x.id && e.type === 'expense'), b))])));
  }
  return L.filter(s => s !== '').join('\n');
}
