/* The panel that opens for adding and editing. */
import { h } from '../core/dom.js';

/* ══════════════════════════ sheet ══════════════════════════ */
export let openSheetEl = null;
export const finePointer = () => matchMedia('(pointer: fine)').matches;
function lockScroll() {
  const y = window.scrollY;
  Object.assign(document.body.style, { position: 'fixed', top: -y + 'px', left: '0', right: '0', width: '100%' });
  return () => { Object.assign(document.body.style, { position: '', top: '', left: '', right: '', width: '' }); window.scrollTo(0, y); };
}
export function openSheet(title, body, { onOpen, footer } = {}) {
  closeSheet(true);
  const wrap = h('div', { class: 'sheet-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const backdrop = h('div', { class: 'sheet-backdrop', onclick: () => closeSheet() });
  const top = h('div', { class: 'sheet-top' },
    h('div', { class: 'grab', 'aria-hidden': 'true' }),
    h('div', { class: 'sheet-head' },
      h('div', { class: 'sheet-title' }, title),
      h('button', { class: 'round-btn', 'aria-label': 'Close', onclick: () => closeSheet() }, '✕')));
  const scroller = h('div', { class: 'sheet-body' }, body);
  const sheet = h('div', { class: 'sheet' }, top, scroller, footer ? h('div', { class: 'sheet-foot' }, footer) : null);
  wrap.append(backdrop, sheet);
  document.body.appendChild(wrap);
  const unlock = lockScroll();

  /* keep the sheet above the on-screen keyboard (iOS does not resize the page for it) */
  const vv = window.visualViewport;
  const sync = () => {
    if (!vv) return;
    wrap.style.top = vv.offsetTop + 'px';
    wrap.style.height = vv.height + 'px';
    wrap.classList.toggle('kb-open', vv.height < window.innerHeight * 0.8);
  };
  vv?.addEventListener('resize', sync); vv?.addEventListener('scroll', sync); sync();

  /* when a field gets focus, bring it into view once the keyboard has settled */
  scroller.addEventListener('focusin', e => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    setTimeout(() => { if (document.activeElement === el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 320);
  });

  /* swipe the top of the sheet down to close it */
  let startY = null, dy = 0;
  top.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || e.target.closest('button')) return;
    startY = e.clientY; dy = 0; sheet.classList.add('dragging'); try { top.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  });
  top.addEventListener('pointermove', e => {
    if (startY === null) return;
    dy = Math.max(0, e.clientY - startY);
    sheet.style.transform = `translateY(${dy}px)`;
  });
  const endDrag = () => {
    if (startY === null) return;
    startY = null; sheet.classList.remove('dragging'); sheet.style.transform = '';
    if (dy > 90) closeSheet();
  };
  top.addEventListener('pointerup', endDrag); top.addEventListener('pointercancel', endDrag);

  wrap._cleanup = () => { vv?.removeEventListener('resize', sync); vv?.removeEventListener('scroll', sync); unlock(); };
  openSheetEl = wrap;
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  /* only jump into a field on a computer; on a phone the keyboard would cover the choices */
  if (finePointer()) setTimeout(() => { onOpen?.(); }, 340);
}
export function closeSheet(instant = false) {
  const wrap = openSheetEl;
  if (!wrap) return;
  openSheetEl = null;
  if (document.activeElement && wrap.contains(document.activeElement)) document.activeElement.blur();
  wrap._cleanup?.();
  if (instant) { wrap.remove(); return; }
  wrap.classList.remove('open');
  setTimeout(() => wrap.remove(), 380);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
