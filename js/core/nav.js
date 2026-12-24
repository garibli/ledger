/* The menu, moving between pages, and page addresses. */
import { PRIMARY, VIEWS, db, ico } from './config.js';
import { animateNext, pageOfUrl, ui } from './state.js';
import { $, clear, h } from './dom.js';
import { save } from './storage.js';
import { openAppearanceSheet } from '../ui/theme.js';
import { aurora } from '../ui/mint.js';
import { gearBusy, gearChange, stopGear } from '../ui/gear.js';
import { hideTip } from '../ui/toast.js';
import { closeSheet, openSheet, openSheetEl } from '../ui/sheet.js';
import { countUp } from '../ui/charts.js';
import { openAccountSheet } from './auth.js';
import { renderView, stalePages } from './data.js';
import { missionCounts } from '../pages/missions.js';
import { openTrip } from '../pages/trips.js';
import { openEntrySheet } from '../features/entry-sheet.js';
import { refreshMarkets } from '../features/markets.js';

/* ══════════════════════════ nav ══════════════════════════ */
export function buildNav() {
  const rail = $('railNav'), dock = $('dock');
  let lastGroup = null;
  Object.entries(VIEWS).forEach(([key, v]) => {
    if (lastGroup !== null && v.group !== lastGroup) rail.appendChild(h('div', { class: 'rail-sep', role: 'presentation' }));
    lastGroup = v.group;
    rail.appendChild(h('button', { class: 'rail-link', dataset: { nav: key }, onclick: () => go(key) }, ico(v.icon), v.title));
  });
  /* phone dock: Home, Expenses, add, Analysis, More */
  const tab = (key, label) => h('button', { class: 'dock-btn', dataset: { nav: key }, onclick: () => go(key) }, ico(VIEWS[key].icon), h('span', null, label));
  dock.append(
    tab('home', 'Home'), tab('expenses', 'Spend'),
    h('button', { class: 'dock-add', id: 'dockAdd', 'aria-label': 'Add expense', onclick: primaryAction }, ico('plus')),
    tab('analysis', 'Analysis'),
    h('button', { class: 'dock-btn', id: 'dockMore', dataset: { more: '1' }, onclick: openMoreSheet }, ico('more'), h('span', null, 'More')));
  $('railAdd').addEventListener('click', primaryAction);
  $('btnThemeTop').addEventListener('click', openAppearanceSheet);
  $('btnRefreshTop').addEventListener('click', refreshMarkets);
  $('btnThemeRail').addEventListener('click', openAppearanceSheet);
  $('btnSignOutRail').addEventListener('click', () => db.auth.signOut());
  $('btnAccount').addEventListener('click', openAccountSheet);
  /* Back and Forward in the browser, and old # links */
  window.addEventListener('popstate', followUrl);
  window.addEventListener('hashchange', followUrl);
  const bar = $('topbar');
  window.addEventListener('scroll', () => bar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
}
let going = null;
function followUrl() {
  const v = pageOfUrl() || 'home';
  if (v === ui.view || v === going) return;
  going = v;
  if (openSheetEl) closeSheet();
  showView(v);
}
export function go(key) { if (key === 'trips') openTrip(null); else showView(key); }
export function primaryAction() {
  const a = PRIMARY[ui.view];
  if (a && ui.view !== 'home' && ui.view !== 'analysis') a.onclick(); else openEntrySheet();
}
export function paintPrimary() {
  const a = PRIMARY[ui.view], use = a && ui.view !== 'home' && ui.view !== 'analysis';
  const label = !use || a.label === 'Add' ? 'Add expense' : /^(add|new)\b/i.test(a.label) ? a.label : 'Add ' + a.label.toLowerCase();
  $('dockAdd')?.setAttribute('aria-label', label);
  if ($('railAddLabel')) $('railAddLabel').textContent = label;
}
function openMoreSheet() {
  const c = missionCounts(), due = c.overdue + c.today;
  const tile = key => h('button', { class: 'more-tile' + (ui.view === key ? ' on' : ''), onclick: () => { closeSheet(); setTimeout(() => go(key), 60); } },
    ico(VIEWS[key].icon), VIEWS[key].title,
    key === 'missions' && due ? h('span', { class: 'nav-badge' + (c.overdue ? ' late' : '') }, String(due)) : null);
  openSheet('More', h('div', null,
    h('div', { class: 'more-grid' }, ['trips', 'invest', 'gold', 'networth', 'missions'].map(tile),
      h('button', { class: 'more-tile', onclick: () => { closeSheet(); setTimeout(openAppearanceSheet, 60); } }, ico('palette'), 'Appearance')),
    h('div', { class: 'more-row' },
      h('button', { class: 'btn btn-ghost', onclick: () => { closeSheet(); openAccountSheet(); } }, 'Account'),
      h('button', { class: 'btn btn-ghost', onclick: () => db.auth.signOut() }, 'Sign out'))));
}
/* light up the page in the menu */
function markMenu(name) {
  document.querySelectorAll('[data-nav]').forEach(b => {
    const on = b.dataset.nav === name;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  /* pages in the More sheet light up More in the dock */
  $('dockMore')?.classList.toggle('active', !['home', 'expenses', 'analysis'].includes(name));
}
let nextView = null;   // the page the gear is bringing
export function showView(name, { intro = true } = {}) {
  if (!VIEWS[name]) name = 'home';
  if (nextView === name) return;                      // already on its way
  const changed = ui.view !== name, old = $('view-' + ui.view);
  const swap = geared => {
    ui.view = name; save('ledger.view', name);
    nextView = null;
    if (stalePages.has(name)) renderView(name);
    markMenu(name);
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'view-' + name; });
    const v = $('view-' + name);
    v.classList.remove('view-enter');
    if (!geared) { void v.offsetWidth; v.classList.add('view-enter'); }
    if (changed) window.scrollTo({ top: 0 });
    going = null;
    /* show this page's own address, so reload, bookmarks and the Back button work */
    if ((pageOfUrl() || 'home') !== name || location.hash)
      history[changed && !location.hash ? 'pushState' : 'replaceState'](null, '', name === 'home' ? './' : VIEWS[name].file);
    document.title = (name === 'home' ? '' : VIEWS[name].title + ' · ') + 'FD Finance';
    hideTip();
    paintPrimary();
    if (intro) playIntro(name);
    aurora.enter(changed && !geared ? v : null);
    return v;
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* pressed another page while the gear is turning: go there at once, no second wait */
  const hurry = gearBusy();
  if (hurry) { stopGear(); nextView = null; }
  if (!changed || hurry || calm || document.hidden || !old?.animate || !document.timeline) { swap(false); return; }
  nextView = name;
  markMenu(name); aurora.enter(null); hideTip();      // the menu answers right away
  gearChange(old, () => swap(true)).catch(err => { console.error(err); stopGear(); if (nextView === name) swap(false); });
}
export function playIntro(name) {
  if (!animateNext.has(name)) return;
  const v = $('view-' + name);
  v.querySelectorAll('.count').forEach(countUp);
  setTimeout(() => { animateNext.delete(name); v.classList.remove('animate'); }, 2000);
}
/* remember what was touched last, so a rebuild can keep that part where it was */
let lastTouched = null;
document.addEventListener('pointerdown', e => { lastTouched = e.target; }, true);
document.addEventListener('keydown', e => { lastTouched = e.target; }, true);
const blockKey = el => (el.querySelector(':scope .section-title')?.textContent || '') + '|' + [...el.classList].filter(c => c !== 'rv' && c !== 'rv-in').join(' ');
function findBlock(root, key, n) { return [...root.children].filter(c => blockKey(c) === key)[n] || null; }
function blockAnchor(root) {
  const kids = [...root.children];
  let blk = lastTouched && root.contains(lastTouched) ? kids.find(c => c.contains(lastTouched)) : null;
  /* nothing touched here: use the first part that is on screen */
  if (!blk) blk = kids.find(c => c.getBoundingClientRect().bottom > 70);
  if (!blk) return null;
  const key = blockKey(blk), n = kids.filter(c => blockKey(c) === key).indexOf(blk);
  return { key, n, top: blk.getBoundingClientRect().top };
}
/* set while a view is being built: true only the first time you open that page */
export let fxOn = true;
export function beginView(name) {
  stalePages.delete(name);
  const root = $('view-' + name);
  /* the page you are looking at keeps its height while it is rebuilt, and the part you
     were using stays at the same spot on screen, so nothing jumps */
  /* if it is rebuilt twice in a row, the first rebuild's spot wins */
  if (!root.hidden && root.offsetHeight && !root._keep) {
    const y = window.scrollY, anchor = blockAnchor(root);
    root._keep = true;
    root.style.minHeight = root.offsetHeight + 'px';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root._keep = false;
      root.style.minHeight = '';
      const now = anchor && findBlock(root, anchor.key, anchor.n);
      if (now) window.scrollBy(0, now.getBoundingClientRect().top - anchor.top);
      else if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    }));
  }
  root.querySelectorAll('.chart').forEach(c => c._ro?.disconnect());
  clear(root);
  fxOn = animateNext.has(name);
  root.classList.toggle('animate', fxOn);
  return root;
}
