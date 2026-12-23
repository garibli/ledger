/* Short messages and tooltips. */
import { $, clear, h } from '../core/dom.js';

/* ══════════════════════════ toast + tooltip ══════════════════════════ */
let toastTimer;
/* action: optional { label, onclick } or a list of them, for example an Undo button */
export function toast(msg, kind = 'ok', action = null) {
  const t = $('toast');
  const acts = action ? [].concat(action) : [];
  clear(t);
  t.appendChild(h('span', null, msg));
  acts.forEach(a => t.appendChild(h('button', { class: 'toast-act', onclick: () => { t.className = 'toast'; clearTimeout(toastTimer); a.onclick(); } }, a.label)));
  t.className = 'toast show' + (kind === 'error' ? ' error' : '') + (acts.length ? ' has-act' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, acts.length > 1 ? 7500 : acts.length ? 5500 : kind === 'error' ? 4200 : 2400);
}
const tipEl = $('tip');
export let tipOwner = null;
export function showTip(x, y, content) {
  clear(tipEl);
  if (content.title) tipEl.appendChild(h('div', { class: 'tip-title' }, content.title));
  (content.rows || []).forEach(r => tipEl.appendChild(h('div', { class: 'tip-row' },
    r.color ? h('i', { class: 'tip-key', style: { background: r.color } }) : null,
    h('strong', null, r.value),
    r.label ? h('span', null, r.label) : null)));
  tipEl.classList.add('show');
  const w = tipEl.offsetWidth, ht = tipEl.offsetHeight;
  let left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2));
  let top = y - ht - 14;
  if (top < 8) top = y + 18;
  tipEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}
export function hideTip() {
  tipEl.classList.remove('show');
  if (tipOwner) { tipOwner.mark?.classList.remove('hot'); tipOwner.chart?.classList.remove('has-hot'); tipOwner = null; }
}
export function bindTip(hit, getContent, mark, chartEl) {
  hit.setAttribute('tabindex', '0');
  const show = (ev) => {
    if (tipOwner && tipOwner.hit !== hit) hideTip();
    const r = hit.getBoundingClientRect();
    const x = ev && ev.clientX != null ? ev.clientX : r.left + r.width / 2;
    const y = ev && ev.clientY != null ? ev.clientY : r.top;
    showTip(x, y, getContent());
    if (mark) mark.classList.add('hot');
    if (chartEl) chartEl.classList.add('has-hot');
    tipOwner = { hit, mark, chart: chartEl };
  };
  hit.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') show(e); });
  hit.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideTip(); });
  hit.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { e.stopPropagation(); show(e); } });
  hit.addEventListener('focus', () => show());
  hit.addEventListener('blur', hideTip);
}
document.addEventListener('pointerdown', () => hideTip());
window.addEventListener('scroll', () => hideTip(), { passive: true });

/* other files can read these values, but only change them through here */
export const setTipOwner = v => (tipOwner = v);
