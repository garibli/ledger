/* Small helpers that build page elements. */

/* ══════════════════════════ dom helpers ══════════════════════════ */
export const $ = id => document.getElementById(id);
export function h(tag, props, ...kids) {
  const n = document.createElement(tag);
  let value;
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'value') value = v;
    else if (k === 'style' && typeof v === 'object') setStyle(n, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  append(n, kids);
  if (value !== undefined) n.value = value;
  return n;
}
const NS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs, ...kids) {
  const n = document.createElementNS(NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'style' && typeof v === 'object') setStyle(n, v);
    else if (k === 'class') n.setAttribute('class', v);
    else n.setAttribute(k, String(v));
  }
  append(n, kids);
  return n;
}
function setStyle(n, obj) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (k.startsWith('--')) n.style.setProperty(k, String(v)); else n.style[k] = v;
  }
}
export function append(n, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    n.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}
export function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
export function shake(el) { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); el.focus(); }
