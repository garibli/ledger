/* What the app remembers while it is open: your data, rates, the page you are on. */
import { VIEWS } from './config.js';
import { todayStr } from './dates.js';
import { load, save } from './storage.js';

/* ══════════════════════════ state ══════════════════════════ */
export let user = null, booted = false;
export let cache = emptyCache();
export let rates = load('ledger.rates', { gbpAzn: null, usdAzn: null, base: 'AZN' });
export let goldSpot = load('ledger.goldSpot', { price: null, cur: 'AZN' });
/* Turkish market from Bigpara: { items: { gram: {buy, sell}, ... }, usdTry, at } */
export let trGold = load('ledger.trGold', null);
export let range = load('ledger.range', { kind: 'month', from: null, to: null });
export let anMode = load('ledger.anMode', 'spend');   // Analysis shows spending or income
export const ui = {
  view: initialView(), day: todayStr(), month: todayStr().slice(0, 7),
  showAllTrades: false, tradeTicker: 'all', tradeSide: 'all', goldStamp: '', flashKey: null,
};
export const animateNext = new Set(Object.keys(VIEWS));

export function emptyCache() { return { entries: [], trades: [], gold: [], thesis: [], prices: {}, priceStamp: null, accounts: [], snapshots: [], missions: [], trips: [], events: [], transfers: [] }; }
/* which page the address bar points to. null for the plain address of the app. Old links like #gold still work */
export function pageOfUrl() {
  const hash = (location.hash || '').slice(1);
  if (VIEWS[hash]) return hash;
  const file = location.pathname.split('/').pop().replace(/\.html$/, '');
  return Object.keys(VIEWS).find(k => k !== 'home' && VIEWS[k].file === file + '.html') || null;
}
function initialView() {
  const page = pageOfUrl();
  if (page) return page;
  /* the new design opens on Home once, after that on the page you used last */
  if (!load('ledger.homeOnce', false)) { save('ledger.homeOnce', true); return 'home'; }
  const saved = load('ledger.view', 'home');
  return VIEWS[saved] ? saved : 'home';
}

/* other files can read these values, but only change them through here */
export const setRates = v => (rates = v);
export const setGoldSpot = v => (goldSpot = v);
export const setTrGold = v => (trGold = v);
export const setUser = v => (user = v);
export const setBooted = v => (booted = v);
export const setCache = v => (cache = v);
export const setAnMode = v => (anMode = v);
export const setRange = v => (range = v);
