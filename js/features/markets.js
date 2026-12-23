/* Live prices and exchange rates. */
import { CUR_NAME, GRAMS_PER_TROY_OZ, db, ico } from '../core/config.js';
import { cache, goldSpot, rates, setGoldSpot, setRates, setTrGold, trGold, ui, user } from '../core/state.js';
import { h, shake } from '../core/dom.js';
import { money, num, parseNum } from '../core/format.js';
import { load, save } from '../core/storage.js';
import { base, fmtRate, pushSettings, ratesReady, syncNote, tryPerUsd } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { field, input, seg } from '../ui/components.js';
import { renderAll } from '../core/data.js';
import { buildHoldings } from '../core/calc.js';
import { renderInvest } from '../pages/investments.js';
import { renderGold } from '../pages/gold.js';
import { renderNetWorth } from '../pages/net-worth.js';
import { renderAnalysis } from '../pages/analysis.js';

export function openRatesSheet() {
  let b = base();
  const g = input({ type: 'text', inputmode: 'decimal', value: rates.gbpAzn ? String(rates.gbpAzn) : '', placeholder: '2.25' });
  const u = input({ type: 'text', inputmode: 'decimal', value: rates.usdAzn ? String(rates.usdAzn) : '', placeholder: '1.70' });
  const e = input({ type: 'text', inputmode: 'decimal', value: rates.eurAzn ? String(rates.eurAzn) : '', placeholder: '1.85' });
  const btn = h('button', { class: 'btn btn-primary block' }, 'Save rates');
  const liveBtn = h('button', { class: 'btn btn-ghost block', style: { marginBottom: '12px' }, onclick: () => fetchLiveRates(liveBtn) }, '↻ Live rates');
  btn.addEventListener('click', () => {
    const gv = parseNum(g.value), uv = parseNum(u.value);
    if (!(gv > 0)) return shake(g);
    if (!(uv > 0)) return shake(u);
    const ev = parseNum(e.value);
    setRates({ gbpAzn: gv, usdAzn: uv, eurAzn: ev > 0 ? ev : null, base: b }); save('ledger.rates', rates); pushSettings();
    closeSheet(); toast('Rates saved. Showing everything in ' + CUR_NAME[b].toLowerCase()); renderAll();
  });
  openSheet('Exchange rates', h('div', null,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Show totals in'), seg([['AZN', '₼ Manat'], ['GBP', '£ Pounds'], ['USD', '$ Dollars']], b, v => { b = v; }, { full: true })),
    h('div', { class: 'field-row' }, field('£1 in manat', g), field('$1 in manat', u)),
    h('div', { class: 'field-row' }, field('€1 in manat', e), h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Lira'), h('div', { class: 'hint', style: { paddingTop: '6px' } }, tryPerUsd() ? '$1 = ₺' + fmtRate(tryPerUsd()) + ', fetched live' : 'Fetched live with ↻ Live rates'))),
    liveBtn,
    h('div', { class: 'hint box' }, (rates.at
      ? 'Live market rates from ' + new Date(rates.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + (tryPerUsd() ? ', and $1 = ₺' + fmtRate(tryPerUsd()) : '') + '. '
      : '') + 'They update by themselves every time you tap ↻ Refresh prices or ↻ Fetch live. You can still type your own and save. Every page uses them, on your phone and your laptop alike.'),
    syncNote()),
    { onOpen: () => g.focus(), footer: btn });
}

export async function savePrice(ticker, price) {
  if (!user || !(price > 0)) return;
  const { error } = await db.from('prices').upsert({ user_id: user.id, ticker, price, updated_at: new Date().toISOString() }, { onConflict: 'user_id,ticker' });
  if (error) return toast('Could not save the price', 'error');
  cache.prices[ticker] = price; cache.priceStamp = new Date().toISOString();
  toast(ticker + ' price saved');
  renderInvest(); renderNetWorth(); renderAnalysis();
}
export async function refreshPrices(ev) {
  if (!user) return;
  const btn = ev?.currentTarget;
  const tickers = [...new Set(buildHoldings().open.map(x => x.ticker))];
  if (!tickers.length) return toast('No open positions to price', 'error');
  if (btn) { btn.disabled = true; btn.textContent = 'Fetching…'; }
  try {
    const { data, error } = await db.functions.invoke('quotes', { body: { tickers: [...tickers, ...FX_TICKERS] } });
    if (error) throw error;
    applyLiveRates(data?.prices);
    const got = Object.fromEntries(Object.entries(data?.prices || {}).filter(([t]) => tickers.includes(t)));
    const names = Object.keys(got);
    if (!names.length) throw new Error('nothing came back');
    const now = new Date().toISOString();
    const { error: e2 } = await db.from('prices').upsert(names.map(t => ({ user_id: user.id, ticker: t, price: Number(got[t]), updated_at: now })), { onConflict: 'user_id,ticker' });
    if (e2) throw e2;
    names.forEach(t => { cache.prices[t] = Number(got[t]); });
    cache.priceStamp = now;
    const failed = (data.failed || []).filter(t => tickers.includes(t));
    toast('Updated ' + names.length + (names.length === 1 ? ' price' : ' prices') + (failed.length ? '. ' + failed.join(', ') + ' failed' : ''));
    renderAll();
  } catch (err) {
    toast('Could not fetch prices (' + (err.message || err) + '). Type them in by hand.', 'error');
    if (btn) { btn.disabled = false; btn.textContent = '↻ Refresh prices'; }
  }
}
/* live exchange rates from the market (the same numbers Google shows):
   $ to ₼, £ to ₼ (worked out as £ to $ times $ to ₼), and $ to ₺ */
const FX_TICKERS = ['AZN=X', 'GBPUSD=X', 'EURUSD=X', 'TRY=X'];
function applyLiveRates(prices) {
  const usdAzn = num(prices?.['AZN=X']), gbpUsd = num(prices?.['GBPUSD=X']), eurUsd = num(prices?.['EURUSD=X']), usdTry = num(prices?.['TRY=X']);
  let done = false;
  if (usdAzn > 0 && gbpUsd > 0) {
    setRates({ ...rates, gbpAzn: Number((gbpUsd * usdAzn).toFixed(4)), usdAzn: Number(usdAzn.toFixed(4)), base: base(), at: new Date().toISOString() });
    if (eurUsd > 0) rates.eurAzn = Number((eurUsd * usdAzn).toFixed(4));
    save('ledger.rates', rates); done = true;
  }
  if (usdTry > 0) { setTrGold({ ...(trGold || { items: {} }), usdTry: Number(usdTry.toFixed(4)) }); save('ledger.trGold', trGold); done = true; }
  if (done) pushSettings(false);
  return done;
}
export async function fetchLiveRates(btn) {
  if (!user) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Fetching…'; }
  try {
    const { data, error } = await db.functions.invoke('quotes', { body: { tickers: FX_TICKERS } });
    if (error) throw error;
    if (!applyLiveRates(data?.prices)) throw new Error('no rates came back');
    closeSheet();
    toast('Live rates: £1 = ₼' + fmtRate(rates.gbpAzn) + ', $1 = ₼' + fmtRate(rates.usdAzn) + (rates.eurAzn ? ', €1 = ₼' + fmtRate(rates.eurAzn) : '') + (tryPerUsd() ? ', $1 = ₺' + fmtRate(tryPerUsd()) : ''));
    renderAll();
  } catch (err) {
    toast('Could not fetch rates (' + (err.message || err) + '). Type them in instead.', 'error');
    if (btn) { btn.disabled = false; btn.textContent = '↻ Live rates'; }
  }
}
export async function fetchGoldPrice(want, btn) {
  if (!user) return;
  btn.disabled = true; btn.textContent = 'Fetching…';
  try {
    const { data, error } = await db.functions.invoke('quotes', { body: { tickers: ['GC=F', ...FX_TICKERS], tr_gold: true } });
    if (error) throw error;
    const oz = data?.prices?.['GC=F'], aznPerUsd = data?.prices?.['AZN=X'], usdTry = data?.prices?.['TRY=X'];
    const now = new Date().toISOString();

    // Turkish market
    let trNote = '';
    applyLiveRates(data?.prices);
    if (data?.tr_gold?.items?.gram) {
      setTrGold({ items: data.tr_gold.items, usdTry: usdTry || tryPerUsd(), at: now });
      save('ledger.trGold', trGold);
    } else if (data && !('tr_gold' in data)) {
      trNote = ' Turkish prices need the new quotes function (v3) in Supabase.';
    } else {
      trNote = ' Turkish prices could not be loaded' + (data?.tr_gold_error ? ' (' + data.tr_gold_error + ')' : '') + '.';
    }

    // world price per gram in dollars; if Yahoo fails, work it out from the Turkish gram price
    let usdG = oz ? oz / GRAMS_PER_TROY_OZ : null;
    if (!usdG && trGold?.items?.gram && tryPerUsd()) usdG = (trGold.items.gram.buy + trGold.items.gram.sell) / 2 / tryPerUsd();
    if (!usdG) throw new Error('no gold price came back');

    let value, cur, how;
    if (want === 'TRY' && trGold?.items?.gram && trGold.at === now) {
      value = (trGold.items.gram.buy + trGold.items.gram.sell) / 2; cur = 'TRY'; how = 'the Turkish gram price (Bigpara)';
    } else if (want === 'TRY' && tryPerUsd()) {
      value = usdG * tryPerUsd(); cur = 'TRY'; how = money(usdG, 'USD') + ' a gram at ₺' + tryPerUsd().toFixed(2) + ' to the dollar';
    } else if (want === 'AZN' && aznPerUsd) {
      value = usdG * aznPerUsd; cur = 'AZN'; how = money(usdG, 'USD') + ' a gram at ' + num(aznPerUsd).toFixed(4) + ' manat to the dollar';
    } else if (want === 'GBP' && ratesReady()) {
      value = usdG * rates.usdAzn / rates.gbpAzn; cur = 'GBP'; how = money(usdG, 'USD') + ' a gram at your saved rates';
    } else {
      value = usdG; cur = 'USD'; how = money(usdG, 'USD') + ' a gram';
    }
    setGoldSpot({ price: Number(value.toFixed(2)), cur }); save('ledger.goldSpot', goldSpot); pushSettings();
    ui.goldStamp = (oz ? 'Gold is ' + money(oz, 'USD') + ' an ounce. ' : '') + 'Price set from ' + how + '. Fetched ' +
      new Date(now).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' + trNote;
    toast(trNote ? 'Gold prices updated.' + trNote : 'Gold prices and live rates updated', trNote ? 'error' : 'ok');
    renderGold(); renderNetWorth(); renderAnalysis();
  } catch (err) {
    toast('Could not fetch gold (' + (err.message || err) + '). Type it in instead.', 'error');
    btn.disabled = false; btn.textContent = '↻ Fetch live';
  }
}
/* one button: investment prices, the gold price and live exchange rates together */
let marketsBusy = false;
function marketsStamp() {
  const t = [cache.priceStamp, load('ledger.marketsAt', null)].filter(Boolean).sort().pop();
  if (!t) return 'Not refreshed yet';
  const min = Math.round((Date.now() - new Date(t)) / 60000);
  return min < 1 ? 'Updated just now' : min < 60 ? 'Updated ' + min + ' min ago' : min < 1440 ? 'Updated ' + Math.round(min / 60) + ' h ago' : 'Updated ' + new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export function refreshButton(cls = '') {
  const lab = h('span', { class: 'rf-text' }, h('b', null, 'Refresh prices'), h('small', null, marketsStamp()));
  return h('button', { class: 'refresh-btn ' + cls + (marketsBusy ? ' busy' : ''), title: 'Refresh investment prices, gold and exchange rates', 'aria-label': 'Refresh investment prices, gold and exchange rates', onclick: refreshMarkets },
    h('span', { class: 'rf-ico', 'aria-hidden': 'true' }, ico('refresh')), cls.includes('icon-only') ? null : lab);
}
export async function refreshMarkets() {
  if (!user || marketsBusy) return;
  marketsBusy = true;
  document.querySelectorAll('.refresh-btn, #btnRefreshTop').forEach(x => x.classList.add('busy'));
  const tickers = [...new Set(buildHoldings().open.map(x => x.ticker))];
  const done = [], failed = [];
  try {
    const { data, error } = await db.functions.invoke('quotes', { body: { tickers: [...tickers, 'GC=F', ...FX_TICKERS], tr_gold: true } });
    if (error) throw error;
    if (applyLiveRates(data?.prices)) done.push('rates');
    const now = new Date().toISOString();
    /* investments */
    const got = Object.fromEntries(Object.entries(data?.prices || {}).filter(([t]) => tickers.includes(t)));
    const names = Object.keys(got);
    if (names.length) {
      const { error: e2 } = await db.from('prices').upsert(names.map(t => ({ user_id: user.id, ticker: t, price: Number(got[t]), updated_at: now })), { onConflict: 'user_id,ticker' });
      if (!e2) { names.forEach(t => { cache.prices[t] = Number(got[t]); }); cache.priceStamp = now; done.push(names.length + (names.length === 1 ? ' price' : ' prices')); }
    }
    tickers.filter(t => !names.includes(t)).forEach(t => failed.push(t));
    /* gold, in the currency you price it in */
    if (data?.tr_gold?.items?.gram) { setTrGold({ items: data.tr_gold.items, usdTry: data.prices?.['TRY=X'] || tryPerUsd(), at: now }); save('ledger.trGold', trGold); }
    const oz = data?.prices?.['GC=F'];
    let usdG = oz ? oz / GRAMS_PER_TROY_OZ : null;
    if (!usdG && trGold?.items?.gram && tryPerUsd()) usdG = (trGold.items.gram.buy + trGold.items.gram.sell) / 2 / tryPerUsd();
    if (usdG) {
      const want = goldSpot.cur || 'USD', aznPerUsd = data?.prices?.['AZN=X'];
      let value = usdG, cur = 'USD';
      if (want === 'TRY' && trGold?.items?.gram && trGold.at === now) { value = (trGold.items.gram.buy + trGold.items.gram.sell) / 2; cur = 'TRY'; }
      else if (want === 'TRY' && tryPerUsd()) { value = usdG * tryPerUsd(); cur = 'TRY'; }
      else if (want === 'AZN' && aznPerUsd) { value = usdG * aznPerUsd; cur = 'AZN'; }
      else if (want === 'GBP' && ratesReady()) { value = usdG * rates.usdAzn / rates.gbpAzn; cur = 'GBP'; }
      setGoldSpot({ price: Number(value.toFixed(2)), cur }); save('ledger.goldSpot', goldSpot); pushSettings();
      ui.goldStamp = (oz ? 'Gold is ' + money(oz, 'USD') + ' an ounce. ' : '') + 'Fetched ' + new Date(now).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.';
      done.push('gold');
    } else failed.push('gold');
    if (!done.length) throw new Error('nothing came back');
    save('ledger.marketsAt', now);
    toast('Updated ' + done.join(', ') + (failed.length ? '. ' + failed.join(', ') + ' failed' : ''), failed.length ? 'error' : 'ok');
  } catch (err) {
    toast('Could not refresh (' + (err.message || err) + '). Try again in a minute.', 'error');
  } finally {
    marketsBusy = false;
    renderAll();
  }
}
