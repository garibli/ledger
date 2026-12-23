/* Exchange rates, page currencies, and settings shared between your devices. */
import { db } from './config.js';
import { cache, goldSpot, rates, setGoldSpot, setRates, setTrGold, trGold, ui, user } from './state.js';
import { h } from './dom.js';
import { money, num, signed } from './format.js';
import { load, save } from './storage.js';
import { toast } from '../ui/toast.js';
import { countEl } from '../ui/charts.js';
import { renderAll } from './data.js';
import { rwAdjTicker } from '../features/runway.js';

export const ratesReady = () => Number(rates.gbpAzn) > 0 && Number(rates.usdAzn) > 0;
/* every page keeps its own display currency, so changing one never changes another.
   Home and Expenses share one ("main"), since they show the same spending. Investments and Gold start in dollars */
const PAGE_CUR_KEYS = ['main', 'analysis', 'networth', 'trips', 'invest', 'gold'];
const pageCurKey = v => ({ invest: 'invest', gold: 'gold', analysis: 'analysis', networth: 'networth', trips: 'trips' })[v] || 'main';
let pageCur = load('ledger.pageCur', null);
export function pageCurs() {
  if (!pageCur) { const m = rates.base || 'AZN'; pageCur = { main: m, analysis: m, networth: m, trips: m, invest: 'USD', gold: 'USD' }; save('ledger.pageCur', pageCur); }
  return pageCur;
}
export const base = () => pageCurs()[pageCurKey(ui.view)] || rates.base || 'AZN';
function toAzn(a, cur, r = rates) {
  a = num(a);
  if (cur === 'AZN') return a;
  if (cur === 'GBP') return r.gbpAzn ? a * r.gbpAzn : NaN;
  if (cur === 'USD') return r.usdAzn ? a * r.usdAzn : NaN;
  if (cur === 'TRY') return r.usdAzn && tryPerUsd() ? a / tryPerUsd() * r.usdAzn : NaN;
  if (cur === 'EUR') return r.eurAzn ? a * r.eurAzn : NaN;
  return NaN;
}
function fromAzn(a, cur, r = rates) {
  a = num(a);
  if (cur === 'AZN') return a;
  if (cur === 'GBP') return r.gbpAzn ? a / r.gbpAzn : NaN;
  if (cur === 'USD') return r.usdAzn ? a / r.usdAzn : NaN;
  if (cur === 'TRY') return r.usdAzn && tryPerUsd() ? a / r.usdAzn * tryPerUsd() : NaN;
  if (cur === 'EUR') return r.eurAzn ? a / r.eurAzn : NaN;
  return NaN;
}
export function tryPerUsd() { return num(trGold?.usdTry) > 0 ? num(trGold.usdTry) : null; }
/* no rate means NaN ("unknown"), never 0: a missing rate must not turn real money into nothing */
export function conv(a, from, to, r = rates) { if (from === to) return num(a); const m = toAzn(a, from, r); return Number.isFinite(m) ? fromAzn(m, to, r) : NaN; }

/* show an amount in the chosen currency when it can be converted, otherwise as it is */
export function shown(a, from) {
  if (ratesReady()) {                 // any currency with a known rate (euro and lira need theirs)
    const v = conv(a, from, base());
    if (Number.isFinite(v)) return { v, cur: base() };
  }
  return { v: num(a), cur: from };
}
export function fmtShown(a, from) { const x = shown(a, from); return money(x.v, x.cur); }
export function signedShown(a, from) { const x = shown(a, from); return signed(x.v, x.cur); }
export function countShown(a, from) { const x = shown(a, from); return countEl(x.v, v => money(v, x.cur)); }
export function fmtRate(r) { return String(Number(Number(r).toFixed(4))); }

/* one shared copy of the rates, display currency and gold price.
   Kept as a few special rows in the prices table (names start with @),
   so it needs no extra table in Supabase. */
const SET_BASES = ['AZN', 'GBP', 'USD'], SET_GOLDCUR = ['AZN', 'GBP', 'USD', 'TRY'];
/* Turkish market items, in the order shown on the Gold page */
export const TR_GOLD_KEYS = ['gram', 'has', 'k22', 'bilezik22', 'k18', 'k14', 'ceyrek', 'yarim', 'tam'];
const TR_KEYS = TR_GOLD_KEYS;
export const TR_NAMES = {
  gram: ['Gram altın', '24 ayar, per gram'], has: ['Has altın', '24 ayar 995, per gram'],
  k22: ['22 ayar', 'per gram'], bilezik22: ['22 ayar bilezik', 'per gram'], k18: ['18 ayar', 'per gram'], k14: ['14 ayar', 'per gram'],
  ceyrek: ['Çeyrek altın', 'one coin, 1.75 g'], yarim: ['Yarım altın', 'one coin, 3.5 g'], tam: ['Tam altın', 'one coin, 7 g'],
};
export const isSettingRow = t => String(t).startsWith('@');
/* daily limit: how much you allow yourself to spend a day. amount null = never set, 0 = turned off.
   The plan (money and an end date) only fills the calculator in the limit sheet. */
export const LIMIT_CURS = ['GBP', 'AZN', 'USD'];
export let dLimit = Object.assign({ amount: null, cur: 'GBP', planAmt: null, planEnd: null }, load('ledger.dailyLimit', {}));
export const limitOn = () => Number(dLimit.amount) > 0;
export let lens = load('ledger.lens', 'everyday') === 'all' ? 'all' : 'everyday';   // what the numbers show: everyday only, or everything
export let runwayCfg = Object.assign({ skip: [], end: null, start: null, startAzn: null, adj: [] }, load('ledger.runway', {}));
/* a date travels as a day number (days since 1 Jan 1970), small enough for any number column */
const ymdNum = d => d ? Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000) : 0;
const numYmd = n => n > 0 ? new Date(Math.round(n) * 86400000).toISOString().slice(0, 10) : null;
let settingsErr = null, settingsWarned = false, pushTimer = null, pushByUser = false;
/* called with the rows of the prices table every time data loads */
export function applySettings(rows, readError) {
  if (readError) { settingsErr = readError.message || 'unknown error'; return; }
  settingsErr = null;
  const m = Object.fromEntries((rows || []).filter(r => isSettingRow(r.ticker)).map(r => [r.ticker, Number(r.price)]));
  if (!Object.keys(m).length) {
    if (ratesReady() || goldSpot.price) pushSettings(false);   // first visit: copy this device's numbers up, silently
    return;
  }
  const b = SET_BASES[m['@BASE']] || rates.base || 'AZN';
  if (PAGE_CUR_KEYS.some(k => ('@CUR|' + k) in m)) { const pc = { ...pageCurs() }; PAGE_CUR_KEYS.forEach(k => { const c = SET_BASES[m['@CUR|' + k]]; if (c) pc[k] = c; }); pageCur = pc; save('ledger.pageCur', pageCur); }
  if (m['@GBPAZN'] > 0 && m['@USDAZN'] > 0) setRates({ ...rates, gbpAzn: m['@GBPAZN'], usdAzn: m['@USDAZN'], base: b });
  if (m['@EURAZN'] > 0) setRates({ ...rates, eurAzn: m['@EURAZN'] });
  else setRates({ ...rates, base: b });
  if (m['@GOLD'] > 0) setGoldSpot({ price: m['@GOLD'], cur: SET_GOLDCUR[m['@GOLDCUR']] || 'AZN' });
  save('ledger.rates', rates); save('ledger.goldSpot', goldSpot);
  if ('@LIMIT' in m && Number.isFinite(m['@LIMIT'])) {
    dLimit = { amount: Math.max(0, m['@LIMIT']), cur: LIMIT_CURS[m['@LIMITCUR']] || 'GBP', planAmt: m['@PLANAMT'] > 0 ? m['@PLANAMT'] : null, planEnd: m['@PLANEND'] > 0 ? numYmd(m['@PLANEND']) : null };
    save('ledger.dailyLimit', dLimit);
  } else if (typeof dLimit.amount === 'number') pushSettings(false);   // set on this device before syncing existed: copy it up
  if (Object.keys(m).some(k => k.startsWith('@RW'))) {
    runwayCfg = { ...runwayCfg, touched: true,
      skip: Object.keys(m).filter(k => k.startsWith('@RWX') && m[k] === 1).map(k => k.slice(4)),
      end: m['@RWEND'] > 0 ? numYmd(m['@RWEND']) : null,
      start: m['@RWSTART'] > 0 ? numYmd(m['@RWSTART']) : null,
      startAzn: Number.isFinite(m['@RWBASE']) && m['@RWSTART'] > 0 ? m['@RWBASE'] : null,
      adj: Object.keys(m).filter(k => /^@RW[AO]\|/.test(k) && m[k] > 0).map(k => { const [tag, cur, name] = k.split('|'); let n = name; try { n = decodeURIComponent(name); } catch { /* keep */ } return { name: n, cur, amt: tag === '@RWO' ? -m[k] : m[k] }; }) };
    save('ledger.runway', runwayCfg);
  }
  const trAt = m['@TRAT'] > 0 ? new Date(m['@TRAT'] * 1000).toISOString() : null;
  if (trAt && (!trGold?.at || trAt > trGold.at)) {
    const items = {};
    TR_KEYS.forEach(k => { if (m['@TR_' + k + '_B'] > 0 && m['@TR_' + k + '_S'] > 0) items[k] = { buy: m['@TR_' + k + '_B'], sell: m['@TR_' + k + '_S'] }; });
    if (items.gram) { setTrGold({ items, usdTry: m['@TRY'] > 0 ? m['@TRY'] : null, at: trAt }); save('ledger.trGold', trGold); }
  }
}
/* byUser = you just changed something. Only then do we bother you if it did not sync. */
export function pushSettings(byUser = true) {
  if (!user) return;
  pushByUser = pushByUser || byUser;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    const loud = pushByUser; pushByUser = false;
    let error = null;
    const now = new Date().toISOString(), rows = [{ ticker: '@BASE', price: Math.max(0, SET_BASES.indexOf(rates.base || 'AZN')) }];
    PAGE_CUR_KEYS.forEach(k => rows.push({ ticker: '@CUR|' + k, price: Math.max(0, SET_BASES.indexOf(pageCurs()[k])) }));
    if (Number(rates.gbpAzn) > 0 && Number(rates.usdAzn) > 0) rows.push({ ticker: '@GBPAZN', price: Number(rates.gbpAzn) }, { ticker: '@USDAZN', price: Number(rates.usdAzn) });
    if (Number(rates.eurAzn) > 0) rows.push({ ticker: '@EURAZN', price: Number(rates.eurAzn) });
    if (Number(goldSpot.price) > 0) rows.push({ ticker: '@GOLD', price: Number(goldSpot.price) }, { ticker: '@GOLDCUR', price: Math.max(0, SET_GOLDCUR.indexOf(goldSpot.cur)) });
    if (typeof dLimit.amount === 'number') {
      rows.push({ ticker: '@LIMIT', price: Math.max(0, Number(dLimit.amount) || 0) }, { ticker: '@LIMITCUR', price: Math.max(0, LIMIT_CURS.indexOf(dLimit.cur)) });
      rows.push({ ticker: '@PLANAMT', price: Number(dLimit.planAmt) > 0 ? Number(dLimit.planAmt) : 0 }, { ticker: '@PLANEND', price: ymdNum(dLimit.planEnd) });
    }
    if (runwayCfg.touched) {   /* Runway: accounts, end date, plan start and the amounts you added by hand */
      const skip = new Set(runwayCfg.skip.map(String));
      cache.accounts.forEach(a => rows.push({ ticker: '@RWX' + a.id, price: skip.has(String(a.id)) ? 1 : 0 }));
      rows.push({ ticker: '@RWEND', price: ymdNum(runwayCfg.end) }, { ticker: '@RWSTART', price: ymdNum(runwayCfg.start) },
        { ticker: '@RWBASE', price: Number.isFinite(runwayCfg.startAzn) ? Math.max(0, runwayCfg.startAzn) : 0 });
      (runwayCfg.adj || []).forEach(x => rows.push({ ticker: rwAdjTicker(x), price: Math.abs(num(x.amt)) }));
    }
    if (trGold?.items?.gram && trGold.at) {
      rows.push({ ticker: '@TRAT', price: Math.round(new Date(trGold.at).getTime() / 1000) });
      if (tryPerUsd()) rows.push({ ticker: '@TRY', price: tryPerUsd() });
      Object.entries(trGold.items).forEach(([k, q]) => { if (TR_KEYS.includes(k)) rows.push({ ticker: '@TR_' + k + '_B', price: q.buy }, { ticker: '@TR_' + k + '_S', price: q.sell }); });
    }
    try { ({ error } = await db.from('prices').upsert(rows.map(r => ({ user_id: user.id, ...r, updated_at: now })), { onConflict: 'user_id,ticker' })); }
    catch (e) { error = { message: e?.message || 'network error' }; }
    if (!error) { settingsErr = null; return; }
    settingsErr = error.message || 'unknown error';
    console.warn('[settings] save failed:', error);
    if (loud && !settingsWarned) {
      settingsWarned = true;
      setTimeout(() => toast('Saved on this device, but not synced to your other devices. Reason: ' + settingsErr, 'error'), 1800);
    }
  }, 250);
}
export function syncNote() {
  return h('div', { class: 'hint' }, settingsErr
    ? '⚠️ Not synced with your other devices yet. Reason: ' + settingsErr
    : '✅ Synced. Your phone and laptop use these same numbers.');
}
export function setBase(v) {
  const k = pageCurKey(ui.view);
  pageCur = { ...pageCurs(), [k]: v }; save('ledger.pageCur', pageCur);
  if (k === 'main') { setRates({ ...rates, base: v }); save('ledger.rates', rates); }
  pushSettings(); renderAll();
}

/* other files can read these values, but only change them through here */
export const putLens = v => (lens = v);
export const setDLimit = v => (dLimit = v);
