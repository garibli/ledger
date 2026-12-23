/* Category filters and search in Analysis. */
import { CAT_EMOJI, EXPENSE_CATS, INCOME_CATS, SUBCATS, SUB_EMOJI } from '../core/config.js';
import { anMode, cache } from '../core/state.js';
import { load, save } from '../core/storage.js';
import { renderAnalysis } from '../pages/analysis.js';
import { matchAcct } from './accounts.js';
import { TRIP_TRANSPORT, tripOf } from '../pages/trips.js';

/* ── filters: categories and subcategories, kept per mode, and a search ── */
export let anFilter = load('ledger.anFilter', {});
export let anQ = '', anDay = null, anSort = 'new', anLimit = 30, anQTimer = null;
export const SUBSEP = ' › ';
export const subKey = (c, sub) => (c || 'Other') + SUBSEP + sub;
export function fState() {
  const k = anMode === 'income' ? 'income' : 'spend';
  if (!anFilter[k]) anFilter[k] = { cats: [], subs: [] };
  return anFilter[k];
}
export function setFilter(cats, subs) { const f = fState(); f.cats = cats; f.subs = subs; save('ledger.anFilter', anFilter); anDay = null; anLimit = 30; renderAnalysis(); }
export const catOn = () => { const f = fState(); return f.cats.length + f.subs.length > 0; };
export function matchCat(e) {
  const f = fState();
  if (!f.cats.length && !f.subs.length) return true;
  return f.cats.includes(e.category || 'Other') || (e.subcategory && f.subs.includes(subKey(e.category, e.subcategory)));
}
/* the words in the search box: spaces or commas split them, "quotes" keep a phrase together */
export function searchTerms(q = anQ) {
  const out = [], re = /"([^"]+)"|([^\s,]+)/g;
  let m;
  while ((m = re.exec(q))) { const t = (m[1] || m[2]).trim().toLowerCase(); if (t && !out.includes(t)) out.push(t); }
  return out;
}
/* an entry matches if it contains any of the words */
export function matchQ(e) {
  const terms = searchTerms();
  if (!terms.length) return true;
  const text = [e.description, e.category, e.subcategory, e.category === 'Trip' ? tripOf(e)?.name : ''].join(' ').toLowerCase();
  return terms.some(t => text.includes(t));
}
export function dropTerm(t) {
  anQ = searchTerms().filter(x => x !== t).map(x => /[\s,]/.test(x) ? '"' + x + '"' : x).join(' ');
  anLimit = 30; renderAnalysis();
}
export const matchAll = e => matchCat(e) && matchQ(e) && matchAcct(e);
/* the one category everything is filtered to, if there is one */
export function oneCat() {
  const f = fState();
  const cs = new Set([...f.cats, ...f.subs.map(x => x.split(SUBSEP)[0])]);
  return cs.size === 1 ? [...cs][0] : null;
}
/* the filter as chips: trip transport kinds show as one Transport chip */
export function filterItems() {
  const f = fState();
  const items = f.cats.map(c => ({ emoji: CAT_EMOJI[c] || '📦', name: c, keys: { cats: [c], subs: [] } }));
  const tripT = ['Transport', ...TRIP_TRANSPORT].map(k => subKey('Trip', k));
  const groupT = tripT.every(k => f.subs.includes(k));
  if (groupT) items.push({ emoji: CAT_EMOJI.Transport || '🚕', name: 'Trip transport', keys: { cats: [], subs: tripT } });
  f.subs.filter(x => !(groupT && tripT.includes(x))).forEach(x => {
    const [c, sub] = x.split(SUBSEP);
    items.push({ emoji: SUB_EMOJI[sub] || CAT_EMOJI[sub] || CAT_EMOJI[c] || '📦', name: sub, keys: { cats: [], subs: [x] } });
  });
  return items;
}
export const filterText = () => filterItems().map(x => x.name).join(', ');
/* every category with its subcategories, from your lists and from what you logged */
export function catTree(type) {
  const tree = new Map();
  (type === 'expense' ? EXPENSE_CATS : INCOME_CATS).forEach(c => tree.set(c, new Set(c === 'Trip' ? [] : (SUBCATS[c] || []))));
  cache.entries.filter(e => e.type === type).forEach(e => {
    const c = e.category || 'Other';
    if (!tree.has(c)) tree.set(c, new Set());
    if (e.subcategory) tree.get(c).add(e.subcategory);
  });
  return tree;
}

/* other files can read these values, but only change them through here */
export const setAnDay = v => (anDay = v);
export const setAnLimit = v => (anLimit = v);
export const setAnQTimer = v => (anQTimer = v);
export const setAnQ = v => (anQ = v);
export const setAnSort = v => (anSort = v);
