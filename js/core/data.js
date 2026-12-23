/* Loads everything from Supabase and refreshes it. */
import { db } from './config.js';
import { booted, cache, ui, user } from './state.js';
import { todayStr } from './dates.js';
import { applySettings, isSettingRow } from './rates.js';
import { toast } from '../ui/toast.js';
import { openSheetEl } from '../ui/sheet.js';
import { paintPrimary, playIntro } from './nav.js';
import { renderExpenses } from '../pages/expenses.js';
import { renderInvest } from '../pages/investments.js';
import { renderGold } from '../pages/gold.js';
import { renderNetWorth } from '../pages/net-worth.js';
import { renderHome } from '../pages/home.js';
import { resetLayers } from '../features/layers.js';
import { renderAnalysis } from '../pages/analysis.js';
import { welcome } from '../ui/welcome.js';
import { paintNavBadge, renderMissions } from '../pages/missions.js';
import { calUi, loadEvents, renderCalendar } from '../pages/calendar.js';
import { loadMissions, renderPass } from '../pages/pass.js';
import { loadTrips, renderTrips } from '../pages/trips.js';
import { checkBook } from '../features/accounts.js';
import { loadTransfers } from '../features/transfers.js';

/* ══════════════════════════ data ══════════════════════════ */
/* Supabase sends at most 1,000 rows at a time, so long lists are read page by page */
async function readAll(make) {
  let all = [];
  for (let from = 0; ; from += 1000) {
    const r = await make().range(from, from + 999);
    if (r.error) return r;
    all = all.concat(r.data || []);
    if ((r.data || []).length < 1000) return { data: all, error: null };
  }
}
export let dataReady = false, refreshSeq = 0, lastRefresh = 0, firstWaiting = false;   // dataReady: your entries and accounts have really arrived
export const onReady = new Set();                                 // an open Add sheet waits here for the accounts
export async function refreshAll(first = false) {
  if (!user) return;
  if (first) firstWaiting = true;
  const seq = ++refreshSeq, who = user.id;
  const missionsLoad = loadMissions(), tripsLoad = loadTrips(), eventsLoad = loadEvents(), transfersLoad = loadTransfers(), bookLoad = checkBook();
  const [e, t, g, th, p, ac, sn] = await Promise.all([
    readAll(() => db.from('entries').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).order('id')),
    readAll(() => db.from('trades').select('*').order('trade_date', { ascending: false }).order('created_at', { ascending: false }).order('id')),
    db.from('gold_items').select('*').order('buy_date', { ascending: false }),
    db.from('thesis').select('*').order('ticker'),
    db.from('prices').select('*'),
    db.from('accounts').select('*').order('sort_order').order('id'),
    db.from('networth_snapshots').select('*').order('snap_date', { ascending: false }),
  ]);
  if (!user || user.id !== who) return;
  /* a newer refresh is on its way: this answer may be from before your last save, so do not use it */
  if (seq !== refreshSeq) return;
  const bad = [e, t, g, th, p, ac, sn].find(r => r.error);
  if (bad) toast('Could not load everything: ' + bad.error.message + '. Showing what was there before', 'error');
  /* a list that failed to load keeps what it had. It never turns into an empty one */
  if (!e.error) cache.entries = (e.data || []).map(x => x.subcategory === 'Metro' ? { ...x, subcategory: 'Subway' } : x);   /* Metro was renamed to Subway */
  if (!t.error) cache.trades = t.data || [];
  if (!g.error) cache.gold = g.data || [];
  if (!th.error) cache.thesis = th.data || [];
  applySettings(p.data, p.error);
  if (!p.error) {
    const shareRows = (p.data || []).filter(r => !isSettingRow(r.ticker));
    cache.prices    = Object.fromEntries(shareRows.map(r => [r.ticker, Number(r.price)]));
    const stamps    = shareRows.map(r => r.updated_at).filter(Boolean).sort();
    cache.priceStamp = stamps.length ? stamps[stamps.length - 1] : null;
  }
  if (!ac.error) cache.accounts = ac.data || [];
  if (!sn.error) cache.snapshots = sn.data || [];
  if (!e.error && !ac.error) { dataReady = true; lastRefresh = Date.now(); [...onReady].forEach(f => f()); }
  await bookLoad;
  await missionsLoad; await tripsLoad; await eventsLoad; await transfersLoad;
  renderAll();
  if (firstWaiting) { firstWaiting = false; welcome.afterLoad(() => playIntro(ui.view)); }
}
/* coming back to the app after a while: load again, so a phone never works with yesterday's balances or date */
let seenDay = todayStr();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !user || !booted) return;
  const t = todayStr();
  if (t !== seenDay) { if (ui.day === seenDay) { ui.day = t; ui.month = t.slice(0, 7); } if (calUi.day === seenDay) { calUi.day = t; calUi.month = t.slice(0, 7); } seenDay = t; }
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
  if (Date.now() - lastRefresh > 60000 && !openSheetEl && !typing) refreshAll();
});
/* Only the page you are looking at is rebuilt. The others are marked out of date and rebuilt
   when you open them, so saving or refreshing never waits for pages you cannot see. */
const PAGE_RENDER = { home: () => renderHome(), expenses: () => renderExpenses(), invest: () => renderInvest(), gold: () => renderGold(),
  networth: () => renderNetWorth(), analysis: () => renderAnalysis(), missions: () => renderMissions(), calendar: () => renderCalendar(), pass: () => renderPass(), trips: () => renderTrips() };
export const stalePages = new Set();
export function renderView(name) { PAGE_RENDER[name]?.(); }
export function renderAll() {
  resetLayers();
  Object.keys(PAGE_RENDER).forEach(k => stalePages.add(k));
  if (!welcome.holding()) renderView(ui.view);      // while the greeting is on screen, wait: it builds the page in its pause
  paintNavBadge(); paintPrimary();
}

export async function removeRow(table, id, label) {
  if (!confirm('Delete ' + label + '? This cannot be undone.')) return;
  const { error } = await db.from(table).delete().eq('id', id);
  if (error) return toast('Could not delete: ' + error.message, 'error');
  toast('Deleted'); refreshAll();
}

/* other files can read these values, but only change them through here */
export const setDataReady = v => (dataReady = v);
export const setRefreshSeq = v => (refreshSeq = v);
