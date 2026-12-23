/* The moving parts of the Mint style, and the command palette. */
import { VIEWS, ico } from '../core/config.js';
import { ui } from '../core/state.js';
import { $, clear, h } from '../core/dom.js';
import { money } from '../core/format.js';
import { todayStr } from '../core/dates.js';
import { base, limitOn, ratesReady } from '../core/rates.js';
import { currentSkin, currentTheme, openAppearanceSheet, paintThemeButtons, setSkin, toggleTheme } from './theme.js';
import { toast } from './toast.js';
import { openAccountSheet } from '../core/auth.js';
import { go } from '../core/nav.js';
import { everydaySpend } from '../features/layers.js';
import { sumBase } from '../features/runway.js';
import { limitPerDay, openLimitSheet } from '../features/daily-limit.js';
import { openAsk } from '../ask/chat.js';
import { openEntriesPdf } from '../features/pdf.js';
import { openEntrySheet } from '../features/entry-sheet.js';
import { refreshMarkets } from '../features/markets.js';
import { openTransferSheet } from '../features/transfers.js';

/* ══════════════════════════ Aurora: the moving parts ══════════════════════════
   Only runs while the Aurora style is on. Everything listens once on the document and does its work
   in one animation frame, so it stays light. Touch screens skip the hover-only parts. */
export const aurora = (() => {
  const on = () => currentSkin() === 'aurora';
  const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;
  let fontsLoaded = false, raf = 0, lastMove = null, tiltEl = null, magEl = null, spotEl = null, wired = false, palette = null;
  /* the light stays where it was and fades out there, so it never sits on a card you are not pointing at */
  function unspot() { spotEl?.classList.remove('spot-on'); spotEl = null; }

  function fonts() {
    if (fontsLoaded || document.getElementById('aurFonts')) { fontsLoaded = true; return; }
    const l = document.createElement('link');
    l.id = 'aurFonts'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&family=Space+Grotesk:wght@500..700&display=swap';
    document.head.appendChild(l); fontsLoaded = true;
  }

  /* one pointer handler: spotlight, tilt, magnetic pull and the sky's lean */
  function frame() {
    raf = 0;
    const e = lastMove; if (!e || !on()) return;
    root.style.setProperty('--px', (e.clientX / innerWidth - .5).toFixed(3));
    root.style.setProperty('--py', (e.clientY / innerHeight - .5).toFixed(3));
    const t = e.target instanceof Element ? e.target : null;
    const card = t?.closest('.panel, .list, .tile, .stat, .login-card, .more-tile, .rp-card, .an-deck, .calc-box, .style-card');
    if (spotEl && spotEl !== card) unspot();
    if (card) {
      const r = card.getBoundingClientRect(); card.style.setProperty('--mx', (e.clientX - r.left) + 'px'); card.style.setProperty('--my', (e.clientY - r.top) + 'px');
      if (spotEl !== card) { card.classList.add('spot-on'); spotEl = card; }
    }
    if (calm()) return;
    const tl = t?.closest('.tile, .month-card');
    if (tiltEl && tiltEl !== tl) untilt(tiltEl);
    if (tl) {
      const r = tl.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      const k = tl.classList.contains('month-card') ? 4 : 7;
      tl.classList.add('aur-tilting'); tl.style.setProperty('--rx', (-y * k).toFixed(2) + 'deg'); tl.style.setProperty('--ry', (x * k).toFixed(2) + 'deg');
      tiltEl = tl;
    }
    const mg = t?.closest('.btn-primary, .round-btn, .rail-add, .mc-add');
    if (magEl && magEl !== mg) unmag(magEl);
    if (mg) {
      const r = mg.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const pull = mg.classList.contains('rail-add') ? .08 : .22;
      mg.style.setProperty('--gx', (dx * pull).toFixed(1) + 'px'); mg.style.setProperty('--gy', (dy * pull * 1.4).toFixed(1) + 'px');
      magEl = mg;
    }
  }
  function untilt(el) { el.classList.remove('aur-tilting'); el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); if (tiltEl === el) tiltEl = null; }
  function unmag(el) { el.style.removeProperty('--gx'); el.style.removeProperty('--gy'); if (magEl === el) magEl = null; }
  function onMove(e) { if (!on() || e.pointerType === 'touch') return; lastMove = e; if (!raf) raf = requestAnimationFrame(frame); }
  function onLeave() { if (tiltEl) untilt(tiltEl); if (magEl) unmag(magEl); unspot(); }

  /* a ripple where you press, and the spot the next page opens from */
  function onDown(e) {
    root.style.setProperty('--vt-x', e.clientX + 'px'); root.style.setProperty('--vt-y', e.clientY + 'px');
    if (!on() || calm()) return;
    const host = e.target instanceof Element ? e.target.closest('.btn, .seg button, .dock-btn, .rail-link, .more-tile, .style-card, .aur-cmd-item, .tile') : null;
    if (!host || host.disabled) return;
    const r = host.getBoundingClientRect(), size = Math.max(r.width, r.height) * 2.4;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const sp = document.createElement('span');
    sp.className = 'aur-ripple'; sp.style.width = sp.style.height = size + 'px';
    sp.style.left = (e.clientX - r.left) + 'px'; sp.style.top = (e.clientY - r.top) + 'px';
    if (host.classList.contains('tile')) host.style.overflow = 'hidden';
    host.appendChild(sp); setTimeout(() => sp.remove(), 700);
  }

  /* the light behind the current page in the rail and the dock */
  function indicator(box, sel, vertical) {
    if (!box) return;
    let ind = box.querySelector(':scope > .aur-ind');
    if (!on()) { ind?.remove(); return; }
    if (!ind) { ind = document.createElement('span'); ind.className = 'aur-ind'; ind.setAttribute('aria-hidden', 'true'); box.prepend(ind); }
    const act = box.querySelector(sel);
    if (!act || !act.offsetParent) { ind.classList.remove('on'); return; }
    if (vertical) { ind.style.top = act.offsetTop + 'px'; ind.style.height = act.offsetHeight + 'px'; }
    else { const w = Math.min(act.offsetWidth - 8, 74); ind.style.left = (act.offsetLeft + (act.offsetWidth - w) / 2) + 'px'; ind.style.width = w + 'px'; }
    requestAnimationFrame(() => ind.classList.add('on'));
  }
  function paintNav() {
    indicator($('railNav'), '.rail-link.active', true);
    indicator($('dock'), '.dock-btn.active', false);
  }
  /* when a page opens, its parts rise in one by one, then the class goes so later rebuilds stay still */
  function enter(v) {
    paintNav();
    if (!on() || calm() || !v) return;
    [...v.children].slice(0, 14).forEach((c, i) => c.style.setProperty('--i', i));
    v.classList.add('aur-stagger');
    clearTimeout(v._aurT); v._aurT = setTimeout(() => v.classList.remove('aur-stagger'), 1500);
  }

  /* ── the command palette ── */
  function commands() {
    const list = [];
    Object.entries(VIEWS).forEach(([k, v]) => list.push({ group: 'Go to', emo: v.emoji, label: v.title, hint: ui.view === k ? 'You are here' : '', run: () => go(k) }));
    list.push(
      { group: 'Do', emo: '✨', label: 'Ask FD, your money assistant', run: () => openAsk() },
      { group: 'Do', emo: '➕', label: 'Add an expense', run: () => openEntrySheet() },
      { group: 'Do', emo: '🎯', label: 'Set your daily limit', run: () => openLimitSheet() },
      { group: 'Do', emo: '🔄', label: 'Refresh prices', run: () => refreshMarkets() },
      { group: 'Look', emo: currentTheme() === 'dark' ? '☀️' : '🌙', label: currentTheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode', run: () => toggleTheme() },
      { group: 'Look', emo: '🎨', label: 'Open Appearance', run: () => openAppearanceSheet() },
      { group: 'Look', emo: '🏦', label: 'Switch to the Classic style', run: () => setSkin('classic') },
      { group: 'Account', emo: '👤', label: 'Account', run: () => openAccountSheet() },
      { group: 'Do', emo: '📄', label: 'Expenses PDF', run: () => openEntriesPdf() },
      { group: 'Do', emo: '🏧', label: 'Cash in / out', run: () => openTransferSheet() });
    return list;
  }
  function score(label, q) {
    if (!q) return 1;
    const L = label.toLowerCase(); let i = 0, s = 0, last = -1;
    for (const ch of q) { const j = L.indexOf(ch, i); if (j < 0) return 0; s += j === last + 1 ? 3 : 1; if (j === 0 || L[j - 1] === ' ') s += 2; last = j; i = j + 1; }
    return s + (L.startsWith(q) ? 5 : 0);
  }
  function mark(label, q) {
    if (!q) return [label];
    const out = []; let i = 0; const L = label.toLowerCase();
    for (const ch of q) { const j = L.indexOf(ch, i); if (j < 0) break; if (j > i) out.push(label.slice(i, j)); out.push(h('mark', null, label[j])); i = j + 1; }
    out.push(label.slice(i)); return out;
  }
  function openPalette() {
    if (palette) return;
    const input = h('input', { type: 'text', placeholder: 'Jump to a page or do something…', 'aria-label': 'Search', autocomplete: 'off', spellcheck: 'false' });
    const listBox = h('div', { class: 'aur-cmd-list', role: 'listbox' });
    let items = [], sel = 0;
    const paint = () => {
      const q = input.value.trim().toLowerCase();
      items = commands().map(c => ({ ...c, s: score(c.label, q) })).filter(c => c.s > 0);
      if (q) items.sort((a, b) => b.s - a.s);
      sel = Math.min(sel, Math.max(0, items.length - 1));
      clear(listBox);
      if (!items.length) { listBox.appendChild(h('div', { class: 'aur-cmd-empty' }, 'Nothing matches “' + input.value.trim() + '”')); return; }
      let g = null;
      items.forEach((c, i) => {
        if (!q && c.group !== g) { g = c.group; listBox.appendChild(h('div', { class: 'aur-cmd-group' }, g)); }
        listBox.appendChild(h('button', { class: 'aur-cmd-item' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': i === sel, onclick: () => run(i), onpointermove: () => { if (sel !== i) { sel = i; paint(); } } },
          h('span', { class: 'emo', 'aria-hidden': 'true' }, c.emo), h('span', null, ...mark(c.label, q)), c.hint ? h('small', null, c.hint) : null));
      });
      listBox.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const run = i => { const c = items[i]; if (!c) return; close(); setTimeout(c.run, 140); };
    const close = () => {
      if (!palette) return;
      const w = palette; palette = null; w.classList.remove('open');
      setTimeout(() => w.remove(), 260); document.removeEventListener('keydown', keys, true);
    };
    const keys = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, items.length); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + items.length) % Math.max(1, items.length); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    };
    input.addEventListener('input', () => { sel = 0; paint(); });
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    palette = h('div', { class: 'aur-cmd-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' },
      h('div', { class: 'aur-cmd-back', onclick: () => close() }),
      h('div', { class: 'aur-cmd' },
        h('div', { class: 'aur-cmd-top' }, ico('search'), input, h('kbd', { class: 'aur-kbd' }, 'Esc')),
        listBox,
        h('div', { class: 'aur-cmd-foot' }, h('span', null, h('kbd', { class: 'aur-kbd' }, '↑'), h('kbd', { class: 'aur-kbd' }, '↓'), 'move'),
          h('span', null, h('kbd', { class: 'aur-kbd' }, '↵'), 'open'), h('span', null, h('kbd', { class: 'aur-kbd' }, mac ? '⌘K' : 'Ctrl K'), 'anywhere'))));
    document.body.appendChild(palette);
    document.addEventListener('keydown', keys, true);
    paint();
    requestAnimationFrame(() => { palette?.classList.add('open'); input.focus(); });
  }

  function wire() {
    if (wired) return; wired = true;
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    document.addEventListener('pointerout', e => { if (!e.relatedTarget) onLeave(); });
    window.addEventListener('blur', onLeave);
    document.addEventListener('scroll', () => { if (spotEl) unspot(); }, { passive: true, capture: true });
    document.addEventListener('pointerdown', onDown, { passive: true, capture: true });
    document.addEventListener('keydown', e => {
      if (!on()) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette ? null : openPalette(); }
    });
    window.addEventListener('resize', () => { if (on()) paintNav(); }, { passive: true });
    $('btnCmdTop')?.addEventListener('click', openPalette);
    $('btnCmdRail')?.addEventListener('click', openPalette);
    const kb = $('btnCmdRail')?.querySelector('kbd'); if (kb) kb.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  }
  function sync() {
    wire();
    if (on()) fonts();
    else { onLeave(); ['--px', '--py'].forEach(p => root.style.removeProperty(p)); }
    paintNav();
  }
  /* a small burst of confetti when an expense still keeps you under today's limit */
  function celebrate(date) {
    if (!on() || !limitOn() || date !== todayStr() || !ratesReady()) return;
    const b = base(), L = limitPerDay(b), spent = sumBase(everydaySpend(date, date), b);
    if (!Number.isFinite(L) || spent > L) return;
    toast('Still under today\'s limit, ' + money(L - spent, b) + ' left 🎉');
    if (calm()) return;
    const cols = ['#2EE6B0', '#59C3FF', '#FFC94A', '#FF7A66', '#FFFFFF'], x0 = innerWidth / 2, y0 = innerHeight - (innerWidth < 960 ? 120 : 90);
    for (let i = 0; i < 34; i++) {
      const p = document.createElement('i'); p.className = 'aur-confetti';
      p.style.background = cols[i % cols.length]; if (i % 4 === 0) p.style.borderRadius = '50%';
      document.body.appendChild(p);
      const a = -Math.PI / 2 + (Math.random() - .5) * 1.9, v = 260 + Math.random() * 300, dx = Math.cos(a) * v, dy = Math.sin(a) * v, spin = (Math.random() - .5) * 900;
      p.animate([
        { transform: `translate(${x0}px, ${y0}px) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${x0 + dx * .8}px, ${y0 + dy}px) rotate(${spin * .6}deg)`, opacity: 1, offset: .55 },
        { transform: `translate(${x0 + dx}px, ${y0 + dy + 260}px) rotate(${spin}deg)`, opacity: 0 },
      ], { duration: 1300 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => p.remove();
    }
  }
  return { fonts, sync, enter, paintNav, openPalette, celebrate };
})();

matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', paintThemeButtons);
