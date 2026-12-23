/* Investments page, its trade and note forms. */
import { db } from '../core/config.js';
import { cache, rates, ui, user } from '../core/state.js';
import { $, h, shake } from '../core/dom.js';
import { money, num, parseAmount, parseNum, pct, plainPct, qty } from '../core/format.js';
import { fmtDate, monthLabel, todayStr } from '../core/dates.js';
import { countShown, fmtShown, shown, signedShown } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { stackBar } from '../ui/charts.js';
import { currencyBar, delBtn, empty, field, input, pageHead, reportBtn, section, sectionWith, seg, stat } from '../ui/components.js';
import { beginView } from '../core/nav.js';
import { refreshAll, removeRow } from '../core/data.js';
import { buildHoldings, tickerColor, tradeMath } from '../core/calc.js';
import { refreshPrices, savePrice } from '../features/markets.js';

/* ══════════════════════════ INVESTMENTS ══════════════════════════ */
export function renderInvest() {
  const root = beginView('invest');
  root.appendChild(pageHead('invest', { label: 'Add trade', onclick: () => openTradeSheet() }, cache.trades.length || cache.gold.length ? reportBtn('invest') : null));
  root.appendChild(currencyBar());

  const totalWith = cache.trades.reduce((a, t) => a + tradeMath(t).total, 0);
  const totalComm = cache.trades.reduce((a, t) => a + num(t.commission), 0);
  const totalAzn = cache.trades.reduce((a, t) => a + (tradeMath(t).azn || 0), 0);
  const totalNo = totalWith - totalComm;
  const { open, closed } = buildHoldings();
  const priced = open.filter(x => x.value !== null);
  const value = priced.reduce((a, x) => a + x.value, 0);
  const basis = priced.reduce((a, x) => a + x.netUsd, 0);
  const gain = value - basis;
  const allPriced = open.length > 0 && priced.length === open.length;

  if (!cache.trades.length) {
    root.appendChild(h('div', { class: 'list' }, empty('📈', 'No investments yet. Add your first trade to start tracking.', { label: 'Add a trade', onclick: () => openTradeSheet() })));
    return;
  }

  root.appendChild(h('div', { class: 'hero' },
    h('div', { class: 'hero-label' }, 'Portfolio value'),
    h('div', { class: 'hero-nums' }, priced.length ? countShown(value, 'USD') : h('span', { class: 'hero-num zero' }, 'Add prices')),
    h('div', { class: 'hero-sub' },
      priced.length ? h('span', { class: 'chip ' + (gain >= 0 ? 'good' : 'bad') }, (gain >= 0 ? '▲ ' : '▼ ') + signedShown(gain, 'USD') + ' (' + pct(basis ? gain / basis * 100 : 0) + ')') : null,
      h('span', null, allPriced ? 'since you bought' : priced.length ? 'on the holdings that have a price' : 'Press Refresh prices below'))));

  root.appendChild(h('div', { class: 'stats four' },
    stat('Invested', fmtShown(totalWith, 'USD'), 'including commission'),
    stat('Shares only', fmtShown(totalNo, 'USD'), 'without commission'),
    stat('Commission', fmtShown(totalComm, 'USD'), totalNo > 0 ? plainPct(totalComm / totalNo * 100, 2) + ' of what you invested' : ''),
    stat('Spent in manat', money(totalAzn, 'AZN'), 'at the rate on each day')));

  if (priced.length) {
    root.appendChild(section('How it is split', 'Each colour stays with its fund, so you can follow it over time.',
      h('div', { class: 'panel' }, stackBar(priced.map(x => ({ label: x.ticker, value: x.value, color: tickerColor(x.ticker) })), v => fmtShown(v, 'USD')))));
  }

  const holdList = h('div', { class: 'list' },
    h('div', { class: 'hold-head', 'aria-hidden': 'true' },
      h('span', null, 'Fund'), h('span', null, 'Shares'), h('span', null, 'Paid in'), h('span', null, 'Average'),
      h('span', null, 'Price now'), h('span', null, 'Value'), h('span', null, 'Gain'), h('span', null, '%'), h('span', null, 'Share')),
    open.map(x => holdingRow(x, value)));
  const stamp = cache.priceStamp ? 'Prices from ' + new Date(cache.priceStamp).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'No prices saved yet';
  const refreshBtn = h('button', { class: 'btn btn-soft sm', onclick: refreshPrices }, '↻ Refresh prices');
  root.appendChild(sectionWith('Holdings', stamp, refreshBtn, holdList,
    h('div', { class: 'foot-note' }, (shown(1, 'USD').cur !== 'USD' ? 'Share prices stay in dollars, as your broker shows them. Totals are converted at your rates. ' : '') +
      'Type a price by hand if the refresh ever fails. It saves when you leave the box.')));

  if (closed.length) {
    root.appendChild(section('Sold completely', null, h('div', { class: 'list' }, closed.map(x => {
      const realised = -x.netUsd;
      return h('div', { class: 'row no-del' },
        h('div', { class: 'bubble emo', 'aria-hidden': 'true' }, '🏁'),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, h('button', { class: 'tick-link', title: 'See every ' + x.ticker + ' trade', onclick: () => filterTrades(x.ticker) }, x.ticker)), h('div', { class: 'row-sub' }, 'Profit or loss after fees')),
        h('div', { class: 'amt' }, h('span', { class: 'chip ' + (realised >= 0 ? 'good' : 'bad') }, signedShown(realised, 'USD'))));
    }))));
  }

  root.appendChild(tradesSection());

  const owned = cache.thesis.filter(x => x.status === 'owned'), watching = cache.thesis.filter(x => x.status === 'watching');
  const noteBtn = h('button', { class: 'btn btn-ghost sm', onclick: () => openThesisSheet() }, '+ Add note');
  const thesisBody = cache.thesis.length ? [
    owned.length ? h('div', { class: 'list' }, h('div', { class: 'group-head' }, h('span', null, 'Why I own it')), owned.map(thesisCard)) : null,
    watching.length ? h('div', { class: 'list', style: { marginTop: '14px' } }, h('div', { class: 'group-head' }, h('span', null, 'Watching')), watching.map(thesisCard)) : null,
  ] : h('div', { class: 'list' }, empty('📝', 'Write down why you bought each fund. It helps when the price drops.'));
  root.appendChild(sectionWith('Notes and earnings dates', null, noteBtn, thesisBody));
}
/* trades, with a filter by ticker and by buy or sell */
function filterTrades(ticker) {
  ui.tradeTicker = ticker; ui.tradeSide = 'all'; ui.showAllTrades = false;
  renderInvest();
  requestAnimationFrame(() => $('tradesSec')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
}
function tradesSection() {
  const all = cache.trades;
  const tickers = [...new Set(all.map(t => t.ticker))].sort((a, b) => a.localeCompare(b));
  if (ui.tradeTicker !== 'all' && !tickers.includes(ui.tradeTicker)) ui.tradeTicker = 'all';
  const byTicker = ui.tradeTicker === 'all' ? all : all.filter(t => t.ticker === ui.tradeTicker);
  const hasSells = byTicker.some(t => t.side === 'Sell');
  if (!hasSells) ui.tradeSide = 'all';
  const rows = ui.tradeSide === 'all' ? byTicker : byTicker.filter(t => t.side === ui.tradeSide);
  const filtered = ui.tradeTicker !== 'all' || ui.tradeSide !== 'all';
  const rerender = () => { ui.showAllTrades = false; renderInvest(); };

  const count = tk => all.filter(t => t.ticker === tk).length;
  /* a dropdown, A to Z, so it stays tidy however many stocks you own */
  const bar = tickers.length > 1 ? h('label', { class: 'tr-pick' },
    h('span', { class: 'caption' }, 'Stock'),
    h('select', { class: 'select', 'aria-label': 'Filter trades by stock', onchange: e => { ui.tradeTicker = e.target.value; rerender(); } },
      h('option', { value: 'all', selected: ui.tradeTicker === 'all' || null }, 'All stocks (' + all.length + ')'),
      tickers.map(tk => h('option', { value: tk, selected: ui.tradeTicker === tk || null }, tk + ' (' + count(tk) + ')')))) : null;
  const sideSeg = hasSells ? seg([['all', 'All'], ['Buy', 'Buys'], ['Sell', 'Sells']], ui.tradeSide, v => { ui.tradeSide = v; rerender(); }) : null;

  const list = h('div', { class: 'list' });
  if (!all.length) list.appendChild(empty('📈', 'No trades yet.'));
  else if (!rows.length) list.appendChild(empty('🔍', 'No ' + (ui.tradeSide === 'Sell' ? 'sells' : 'buys') + ' for ' + ui.tradeTicker + '.'));
  else {
    const shownRows = ui.showAllTrades ? rows : rows.slice(0, filtered ? 12 : 6);
    if (filtered) {
      /* group by month so you can see when you bought */
      let lastMonth = null;
      shownRows.forEach(t => {
        const ym = String(t.trade_date).slice(0, 7);
        if (ym !== lastMonth) {
          lastMonth = ym;
          const inMonth = rows.filter(x => String(x.trade_date).slice(0, 7) === ym);
          list.appendChild(h('div', { class: 'group-head' }, h('span', null, monthLabel(ym)), h('span', { class: 'gtot' }, inMonth.length + (inMonth.length === 1 ? ' trade' : ' trades'))));
        }
        list.appendChild(tradeRow(t));
      });
    } else shownRows.forEach(t => list.appendChild(tradeRow(t)));
    if (rows.length > shownRows.length || ui.showAllTrades && rows.length > (filtered ? 12 : 6))
      list.appendChild(h('button', { class: 'more-btn', onclick: () => { ui.showAllTrades = !ui.showAllTrades; renderInvest(); } },
        ui.showAllTrades ? 'Show fewer' : 'Show all ' + rows.length + ' trades'));
  }

  const sec = sectionWith('Trades', filtered ? rows.length + ' of ' + all.length + ' trades' : null,
    filtered ? h('button', { class: 'btn btn-ghost sm', onclick: () => { ui.tradeTicker = 'all'; ui.tradeSide = 'all'; rerender(); } }, 'Clear filter') : null,
    bar || sideSeg ? h('div', { class: 'tr-tools' }, bar, sideSeg) : null,
    ui.tradeTicker !== 'all' ? tickerSummary(ui.tradeTicker, byTicker) : null,
    list);
  sec.id = 'tradesSec';
  return sec;
}
/* a short story for one ticker: how much you bought, at what average, first and last time */
function tickerSummary(tk, rows) {
  const buys = rows.filter(t => t.side !== 'Sell'), sells = rows.filter(t => t.side === 'Sell');
  const sum = (arr, f) => arr.reduce((a, t) => a + f(t), 0);
  const boughtQty = sum(buys, t => num(t.quantity)), soldQty = sum(sells, t => num(t.quantity));
  const spent = sum(buys, t => tradeMath(t).total), got = sum(sells, t => -tradeMath(t).total);
  const avg = boughtQty ? sum(buys, t => num(t.quantity) * num(t.price_per_share)) / boughtQty : 0;
  const fees = sum(rows, t => tradeMath(t).comm);
  const dates = rows.map(t => String(t.trade_date)).sort();
  const span = dates.length > 1 ? 'From ' + fmtDate(dates[0]) + ' to ' + fmtDate(dates[dates.length - 1]) : 'On ' + fmtDate(dates[0]);
  const held = boughtQty - soldQty;
  return h('div', { class: 'tr-sum' },
    h('div', { class: 'stats four' },
      stat('Bought', qty(boughtQty) + (boughtQty === 1 ? ' share' : ' shares'), buys.length + (buys.length === 1 ? ' buy' : ' buys') + ', ' + money(spent, 'USD') + ' with fees'),
      stat('Average buy price', money(avg, 'USD'), 'per share, before fees'),
      sells.length ? stat('Sold', qty(soldQty) + (soldQty === 1 ? ' share' : ' shares'), sells.length + (sells.length === 1 ? ' sell' : ' sells') + ', ' + money(got, 'USD') + ' after fees')
        : stat('Still holding', qty(held) + (held === 1 ? ' share' : ' shares'), 'never sold'),
      stat('Fees paid', money(fees, 'USD'), rows.length + (rows.length === 1 ? ' trade' : ' trades'))),
    h('div', { class: 'foot-note' }, span + '.' + (sells.length ? (held > 1e-9 ? ' You still hold ' + qty(held) + (held === 1 ? ' share.' : ' shares.') : ' You sold all of it.') : '')));
}
function holdingRow(x, total) {
  const color = tickerColor(x.ticker);
  const inp = h('input', { class: 'px-input', type: 'text', inputmode: 'decimal', value: x.price !== null ? String(x.price) : '', placeholder: '0.00', 'aria-label': 'Current price of ' + x.ticker });
  inp.addEventListener('change', () => { const v = parseAmount(inp.value); if (v > 0) savePrice(x.ticker, v); else shake(inp); });
  const gainChip = x.gain === null ? h('span', { class: 'chip neutral' }, 'no price')
    : h('span', { class: 'chip ' + (x.gain >= 0 ? 'good' : 'bad') }, signedShown(x.gain, 'USD'));
  const gp = x.gain === null || !x.netUsd ? '—' : pct(x.gain / x.netUsd * 100);
  return h('div', { class: 'hold-row' },
    h('div', { class: 'h-tick' }, h('i', { class: 'dot', style: { background: color } }),
      h('button', { class: 'tick-link', title: 'See every ' + x.ticker + ' trade', onclick: () => filterTrades(x.ticker) }, x.ticker)),
    h('div', { class: 'h-meta' }, qty(x.shares) + (num(x.shares) === 1 ? ' share' : ' shares') + ', average ' + money(x.avg, 'USD')),
    h('div', { class: 'h-shares' }, qty(x.shares)),
    h('div', { class: 'h-netin' }, fmtShown(x.netUsd, 'USD')),
    h('div', { class: 'h-avg' }, money(x.avg, 'USD')),
    h('div', { class: 'h-price' }, h('span', { class: 'plabel' }, 'Price now'), inp,
      h('span', { class: 'plabel' }, x.value !== null && total ? plainPct(x.value / total * 100) + ' of portfolio' : '')),
    h('div', { class: 'h-value' }, x.value !== null ? fmtShown(x.value, 'USD') : '—'),
    h('div', { class: 'h-gain' }, gainChip),
    h('div', { class: 'h-pct ' + (x.gain === null ? '' : x.gain >= 0 ? 'pos' : 'neg') }, gp),
    h('div', { class: 'h-weight' }, x.value !== null && total ? plainPct(x.value / total * 100) : '—'));
}
function tradeRow(t) {
  const m = tradeMath(t), sell = t.side === 'Sell';
  return h('div', { class: 'row' },
    h('div', { class: 'bubble', style: { background: 'transparent' } }, h('span', { class: 'side-pill ' + (sell ? 'sell' : 'buy') }, t.side)),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, t.ticker + ', ' + qty(t.quantity) + ' at ' + money(t.price_per_share, 'USD')),
      h('div', { class: 'row-sub wrap' }, fmtDate(t.trade_date) + (t.trade_time ? ', ' + String(t.trade_time).slice(0, 5) : '') + (t.platform ? ', ' + t.platform : '') + ', fee ' + money(m.comm, 'USD'))),
    h('div', null,
      h('div', { class: 'amt' + (sell ? ' in' : '') }, (sell ? '+' : '') + money(Math.abs(m.total), 'USD')),
      m.azn !== null ? h('div', { class: 'amt-sub' }, money(Math.abs(m.azn), 'AZN')) : null),
    delBtn(() => removeRow('trades', t.id, 'this trade'), 'Delete trade'));
}
function thesisCard(x) {
  return h('div', { class: 'thesis' },
    h('div', { class: 'thesis-top' },
      h('span', { class: 'thesis-tick' }, x.ticker),
      h('span', { class: 'thesis-co' }, x.company || ''),
      x.next_earnings ? h('span', { class: 'chip accent' }, '🗓️ ' + fmtDate(x.next_earnings)) : null,
      h('button', { class: 'icon-btn', 'aria-label': 'Edit note for ' + x.ticker, title: 'Edit', onclick: () => openThesisSheet(x), style: { color: 'var(--ink-2)' } }, '✎'),
      delBtn(() => removeRow('thesis', x.id, 'this note'), 'Delete note')),
    x.why ? h('p', null, x.why) : null,
    x.sell_trigger ? h('p', { class: 'sell' }, 'I would sell if: ' + x.sell_trigger) : null);
}

function openTradeSheet() {
  let side = 'Buy';
  const t = todayStr();
  const f = {
    date: input({ type: 'date', value: t }), time: input({ type: 'time', value: new Date().toTimeString().slice(0, 5) }),
    ticker: input({ type: 'text', maxlength: 12, placeholder: 'VEU', autocapitalize: 'characters', style: { textTransform: 'uppercase' } }),
    qty: input({ type: 'text', inputmode: 'decimal', placeholder: '1' }), price: input({ type: 'text', inputmode: 'decimal', placeholder: '0.00' }),
    comm: input({ type: 'text', inputmode: 'decimal', placeholder: '1.00', value: '1.00' }), fx: input({ type: 'text', inputmode: 'decimal', value: rates.usdAzn ? String(rates.usdAzn) : '1.70' }),
    plat: input({ type: 'text', maxlength: 40, value: 'ABB' }), note: input({ type: 'text', maxlength: 200, placeholder: 'Why this purchase' }),
  };
  const preview = h('div', { class: 'hint box', hidden: true });
  const upd = () => {
    const m = tradeMath({ side, quantity: parseNum(f.qty.value), price_per_share: parseAmount(f.price.value), commission: parseAmount(f.comm.value), fx_rate: parseNum(f.fx.value) });
    if (!m.cost) { preview.hidden = true; return; }
    preview.hidden = false;
    preview.textContent = 'Shares cost ' + money(m.cost, 'USD') + ' plus a fee of ' + money(m.comm, 'USD') + '. ' +
      (side === 'Sell' ? 'You receive ' : 'You pay ') + money(Math.abs(m.total), 'USD') + (m.azn !== null ? ', which is ' + money(Math.abs(m.azn), 'AZN') + '.' : '.');
  };
  ['qty', 'price', 'comm', 'fx'].forEach(k => f[k].addEventListener('input', upd));
  const btn = h('button', { class: 'btn btn-primary block' }, 'Save trade');
  btn.addEventListener('click', async () => {
    const ticker = f.ticker.value.trim().toUpperCase(), q = parseNum(f.qty.value), p = parseAmount(f.price.value);
    if (!ticker) return shake(f.ticker);
    if (!(q > 0)) return shake(f.qty);
    if (!(p > 0)) return shake(f.price);
    btn.disabled = true; btn.textContent = 'Saving…';
    const { error } = await db.from('trades').insert([{
      trade_date: f.date.value || t, trade_time: f.time.value || null, ticker, side, quantity: q, price_per_share: p,
      commission: parseAmount(f.comm.value), fx_rate: parseNum(f.fx.value) || null,
      platform: f.plat.value.trim() || null, note: f.note.value.trim() || null, user_id: user.id,
    }]);
    btn.disabled = false; btn.textContent = 'Save trade';
    if (error) return toast('Could not save: ' + error.message, 'error');
    closeSheet(); toast('Trade saved'); refreshAll();
  });
  openSheet('Add a trade', h('div', null,
    h('div', { class: 'field' }, seg([['Buy', 'Buy', 'in'], ['Sell', 'Sell', 'out']], side, v => { side = v; upd(); }, { full: true })),
    h('div', { class: 'field-row' }, field('Fund', f.ticker), field('Quantity', f.qty)),
    h('div', { class: 'field-row' }, field('Price per share, $', f.price), field('Fee, $', f.comm)),
    h('div', { class: 'field-row' }, field('Date', f.date), field('Time', f.time)),
    h('div', { class: 'field-row' }, field('Manat per $1', f.fx), field('Platform', f.plat)),
    field('Note', f.note), preview), { onOpen: () => f.ticker.focus(), footer: btn });
}

function openThesisSheet(existing) {
  let status = existing?.status || 'owned';
  const tk = input({ type: 'text', maxlength: 12, value: existing?.ticker || '', style: { textTransform: 'uppercase' } });
  const co = input({ type: 'text', maxlength: 80, value: existing?.company || '' });
  const dt = input({ type: 'date', value: existing?.next_earnings || '' });
  const why = h('textarea', { class: 'textarea', maxlength: 500, value: existing?.why || '' });
  const sell = h('textarea', { class: 'textarea', maxlength: 500, value: existing?.sell_trigger || '' });
  const btn = h('button', { class: 'btn btn-primary block' }, existing ? 'Save changes' : 'Save note');
  btn.addEventListener('click', async () => {
    const ticker = tk.value.trim().toUpperCase();
    if (!ticker) return shake(tk);
    const row = { user_id: user.id, ticker, company: co.value.trim() || null, status, why: why.value.trim() || null, sell_trigger: sell.value.trim() || null, next_earnings: dt.value || null };
    const match = existing || cache.thesis.find(x => x.ticker === ticker);
    btn.disabled = true;
    const { error } = match ? await db.from('thesis').update(row).eq('id', match.id) : await db.from('thesis').insert([row]);
    btn.disabled = false;
    if (error) return toast('Could not save: ' + error.message, 'error');
    closeSheet(); toast('Note saved'); refreshAll();
  });
  openSheet(existing ? 'Edit note' : 'Add a note', h('div', null,
    h('div', { class: 'field' }, seg([['owned', 'I own it'], ['watching', 'Watching']], status, v => { status = v; }, { full: true })),
    h('div', { class: 'field-row' }, field('Fund', tk), field('Company', co)),
    field('Why I own it', why), field('What would make me sell', sell), field('Next earnings date', dt)),
    { onOpen: () => (existing ? why : tk).focus(), footer: btn });
}
