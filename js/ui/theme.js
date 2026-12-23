/* Light and dark, Classic and Mint. */
import { ico } from '../core/config.js';
import { $, clear, h } from '../core/dom.js';
import { load, save } from '../core/storage.js';
import { aurora } from './mint.js';
import { openSheet } from './sheet.js';
import { seg } from './components.js';
import { renderAll } from '../core/data.js';

/* ══════════════════════════ theme ══════════════════════════ */
/* ── appearance: a colour theme, and light, dark or auto (follows the phone or computer) ── */
/* the two styles. Classic is the cobalt bank look; Aurora is glass, glow and motion */
/* "aurora" is the code name of the Mint style, kept so a saved choice still works */
const SKINS = [
  { key: 'classic', name: 'Classic', note: 'Clean bank blue, calm and quiet' },
  { key: 'aurora', name: 'Mint', note: 'Fresh mint and coral, glass, motion and quick search' },
];
export function currentTheme() {
  const set = document.documentElement.getAttribute('data-theme');
  if (set) return set;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
const themeMode = () => load('ledger.theme', 'light');                       // light, dark or auto
export const currentSkin = () => document.documentElement.getAttribute('data-skin') === 'aurora' ? 'aurora' : 'classic';
export function paintThemeButtons() {
  clear($('btnThemeTop')); $('btnThemeTop').appendChild(ico('palette'));
  $('btnThemeTop').setAttribute('aria-label', 'Appearance'); $('btnThemeTop').title = 'Appearance';
  clear($('btnThemeRail')); $('btnThemeRail').append(ico('palette'), 'Theme');
  /* the phone's status bar takes the page colour */
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--page').trim() || '#F4F6FA');
}
/* change smoothly: a quick cross fade where the browser can */
function withFade(fn) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !calm) { try { document.startViewTransition(fn); return; } catch { /* plain */ } }
  fn();
}
function setMode(mode) {
  withFade(() => {
    if (mode === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', mode);
    save('ledger.theme', mode);
    paintThemeButtons(); renderAll();
  });
}
export function setSkin(key) {
  if (key === 'aurora') aurora.fonts();
  withFade(() => {
    if (key === 'aurora') document.documentElement.setAttribute('data-skin', 'aurora');
    else document.documentElement.removeAttribute('data-skin');
    save('ledger.skin', key);
    paintThemeButtons(); renderAll();
    aurora.sync();
  });
}
export function toggleTheme() { setMode(currentTheme() === 'dark' ? 'light' : 'dark'); }
/* a tiny drawing of each style, so you can see it before you pick it */
function stylePreview(key, dark) {
  const P = key === 'aurora'
    ? (dark ? { page: '#08101C', blobs: 'radial-gradient(60% 70% at 15% 10%, rgba(46,230,176,.38), transparent 70%), radial-gradient(55% 60% at 95% 20%, rgba(90,184,255,.28), transparent 70%), radial-gradient(60% 60% at 60% 110%, rgba(255,122,102,.32), transparent 70%)', glass: 'rgba(255,255,255,.07)', rim: 'rgba(255,255,255,.16)', ink: '#F2F6FB' }
            : { page: '#F6F3EC', blobs: 'radial-gradient(60% 70% at 15% 10%, rgba(46,230,176,.45), transparent 70%), radial-gradient(55% 60% at 95% 20%, rgba(255,201,74,.38), transparent 70%), radial-gradient(60% 60% at 60% 110%, rgba(255,122,102,.3), transparent 70%)', glass: 'rgba(255,255,255,.85)', rim: 'rgba(255,255,255,.95)', ink: '#0E1A2B' })
    : (dark ? { page: '#0A0E17', surface: '#121826', line: '#232D40', ink: '#EEF2F8', accent: '#6D8BFF', card: 'radial-gradient(130% 120% at 100% 0%, #3B57E6, #2340C8 45%, #13246F)' }
            : { page: '#F4F6FA', surface: '#FFFFFF', line: '#E6E9F0', ink: '#0E1726', accent: '#2146E0', card: 'radial-gradient(130% 120% at 100% 0%, #4C6BFF, #2146E0 45%, #142C9C)' });
  if (key === 'aurora') return h('span', { class: 'style-prev', style: { background: P.blobs + ', ' + P.page } },
    h('i', { style: { left: '8px', top: '8px', bottom: '8px', width: '18px', borderRadius: '9px', background: P.glass, boxShadow: `0 0 0 1px ${P.rim} inset` } }),
    h('i', { style: { left: '34px', top: '10px', right: '10px', height: '46px', borderRadius: '12px', background: 'radial-gradient(70% 90% at 0% 100%, rgba(255,122,102,.55), transparent 60%), radial-gradient(130% 120% at 100% 0%, #1BCF9F, #0C8574 45%, #0B3047)' } }),
    h('i', { style: { left: '34px', top: '64px', width: 'calc(50% - 26px)', height: '38px', borderRadius: '10px', background: P.glass, boxShadow: `0 0 0 1px ${P.rim} inset` } }),
    h('i', { style: { right: '10px', top: '64px', width: 'calc(50% - 26px)', height: '38px', borderRadius: '10px', background: P.glass, boxShadow: `0 0 0 1px ${P.rim} inset` } }),
    h('i', { style: { left: '42px', top: '20px', width: '34px', height: '5px', borderRadius: '3px', background: 'rgba(255,255,255,.75)' } }),
    h('i', { style: { left: '42px', top: '31px', width: '58px', height: '10px', borderRadius: '4px', background: '#fff' } }));
  return h('span', { class: 'style-prev', style: { background: P.page, boxShadow: `0 0 0 1px ${P.line} inset` } },
    h('i', { style: { left: 0, top: 0, bottom: 0, width: '26px', background: P.surface, borderRight: `1px solid ${P.line}` } }),
    h('i', { style: { left: '7px', top: '10px', width: '12px', height: '12px', borderRadius: '4px', background: P.accent } }),
    h('i', { style: { left: '34px', top: '10px', right: '10px', height: '46px', borderRadius: '10px', background: P.card } }),
    h('i', { style: { left: '34px', top: '64px', width: 'calc(50% - 26px)', height: '38px', borderRadius: '8px', background: P.surface, border: `1px solid ${P.line}` } }),
    h('i', { style: { right: '10px', top: '64px', width: 'calc(50% - 26px)', height: '38px', borderRadius: '8px', background: P.surface, border: `1px solid ${P.line}` } }),
    h('i', { style: { left: '42px', top: '20px', width: '34px', height: '5px', borderRadius: '3px', background: 'rgba(255,255,255,.75)' } }),
    h('i', { style: { left: '42px', top: '31px', width: '58px', height: '10px', borderRadius: '4px', background: '#fff' } }));
}
export function openAppearanceSheet() {
  const grid = h('div', { class: 'style-grid', role: 'radiogroup', 'aria-label': 'Style' });
  const paint = () => {
    clear(grid);
    const dark = currentTheme() === 'dark';
    SKINS.forEach(s => {
      const on = currentSkin() === s.key;
      grid.appendChild(h('button', { class: 'style-card' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on, onclick: () => { if (!on) { setSkin(s.key); setTimeout(paint, 80); } } },
        stylePreview(s.key, dark),
        h('span', { class: 'style-name' }, s.name, on ? h('span', { class: 'style-check', 'aria-hidden': 'true' }, '✓') : null),
        h('span', { class: 'style-note' }, s.note)));
    });
  };
  const modeSeg = () => seg([['light', '☀️ Light'], ['dark', '🌙 Dark'], ['auto', 'Auto']], themeMode(), v => { setMode(v); setTimeout(paint, 80); }, { full: true });
  paint();
  openSheet('Appearance', h('div', null,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Style'), grid),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Mode'), modeSeg(),
      h('div', { class: 'hint', style: { marginTop: '8px' } }, 'Auto follows your phone or computer, light by day and dark at night if it is set that way.')),
    h('div', { class: 'hint' }, 'Saved on this device. Both styles have a light and a dark version, and every page works the same in both.')));
}
