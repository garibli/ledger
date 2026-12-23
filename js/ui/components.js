/* Shared pieces: sections, buttons, currency list, account cards, form fields. */
import { ACCOUNT_KINDS, CAT_EMOJI, PRIMARY, SUB_EMOJI, SYM, VIEWS } from '../core/config.js';
import { cache, rates } from '../core/state.js';
import { clear, h } from '../core/dom.js';
import { money, num } from '../core/format.js';
import { base, fmtRate, ratesReady, setBase } from '../core/rates.js';
import { tripLabel } from '../pages/trips.js';
import { openEntriesPdf, openReportSheet } from '../features/pdf.js';
import { openRatesSheet } from '../features/markets.js';

/* ══════════════════════════ small components ══════════════════════════ */
export function pageHead(view, action, extra = null) {
  const v = VIEWS[view];
  if (action) PRIMARY[view] = action;
  return h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, v.emoji), v.title),
    h('div', { class: 'page-actions' }, extra,
      action ? h('button', { class: 'btn btn-primary page-action', onclick: action.onclick },
        h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'), action.label) : null));
}
export const entriesPdfBtn = (get = () => ({})) => h('button', { class: 'btn btn-ghost sm report-btn', title: 'Make a PDF list of your expenses', onclick: () => openEntriesPdf(get()) },
  h('span', { class: 'emo', 'aria-hidden': 'true' }, '📄'), h('span', { class: 'rb-long' }, 'Expenses PDF'), h('span', { class: 'rb-short' }, 'PDF'));
export const reportBtn = from => h('button', { class: 'btn btn-ghost sm report-btn', title: 'Make a PDF of your investments and gold', onclick: () => openReportSheet(from) },
  h('span', { class: 'emo', 'aria-hidden': 'true' }, '📄'), h('span', { class: 'rb-long' }, 'Generate document'), h('span', { class: 'rb-short' }, 'PDF'));
export function section(title, note, ...body) {
  return h('section', { class: 'section' },
    h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, title), note ? h('div', { class: 'section-note' }, note) : null)),
    body);
}
export function sectionWith(title, note, right, ...body) {
  return h('section', { class: 'section' },
    h('div', { class: 'section-head' }, h('div', null, h('h2', { class: 'section-title' }, title), note ? h('div', { class: 'section-note' }, note) : null), right),
    body);
}
export function currencyBar() {
  const ready = ratesReady();
  return h('div', { class: 'filter-line currency-bar' },
    h('span', { class: 'caption' }, 'Show in'),
    seg([['GBP', '£'], ['AZN', '₼'], ['USD', '$']], base(), setBase),
    h('button', { class: 'btn btn-ghost sm', onclick: openRatesSheet },
      ready ? '💱 £1 = ₼' + fmtRate(rates.gbpAzn) + ', $1 = ₼' + fmtRate(rates.usdAzn) : '💱 Set rates'));
}
export function stat(label, value, note, cls = '') { return h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value ' + cls }, value), note ? h('div', { class: 'stat-note' }, note) : null); }
export function empty(emoji, text, action) {
  return h('div', { class: 'empty' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, emoji), text,
    action ? h('div', null, h('button', { class: 'btn btn-soft sm', onclick: action.onclick }, action.label)) : null);
}
export function delBtn(onclick, label = 'Delete') { return h('button', { class: 'icon-btn', 'aria-label': label, title: label, onclick }, '✕'); }
export function emojiFor(e) {
  if (e.category === 'Trip') return SUB_EMOJI[e.subcategory] || CAT_EMOJI[e.subcategory] || '🧳';
  return SUB_EMOJI[e.subcategory] || CAT_EMOJI[e.category] || '📦';
}
export function catLabel(e) { return e.category === 'Trip' ? tripLabel(e) : e.subcategory ? e.category + ', ' + e.subcategory : e.category; }
export function seg(options, value, onChange, { full = false, cls = '' } = {}) {
  const wrap = h('div', { class: 'seg' + (full ? ' full' : '') + (cls ? ' ' + cls : ''), role: 'radiogroup' });
  const render = val => wrap.querySelectorAll('button').forEach(b => { const on = b.dataset.v === val; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  options.forEach(([v, label, extra]) => wrap.appendChild(h('button', { type: 'button', role: 'radio', dataset: { v }, class: extra || '', onclick: () => { render(v); onChange(v); } }, label)));
  render(value);
  return wrap;
}
/* one button that opens a list of currencies */
const CUR_FULL = { GBP: 'British pound', AZN: 'Azerbaijani manat', USD: 'US dollar', EUR: 'Euro', TRY: 'Turkish lira' };
export function curPicker(list, value, onChange) {
  let val = value;
  const wrap = h('div', { class: 'curp' });
  const btn = h('button', { type: 'button', class: 'curp-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' });
  const menu = h('div', { class: 'curp-menu', role: 'listbox', 'aria-label': 'Currency', hidden: true });
  const paint = () => {
    clear(btn); btn.append(h('b', null, SYM[val]), h('span', null, val), h('i', { 'aria-hidden': 'true' }));
    btn.setAttribute('aria-label', 'Currency: ' + CUR_FULL[val] + '. Press to change');
    clear(menu); list.forEach(c => menu.appendChild(h('button', { type: 'button', role: 'option', 'aria-selected': c === val, dataset: { v: c }, class: c === val ? 'on' : '', onclick: () => { val = c; close(true); paint(); onChange(c); } },
      h('b', null, SYM[c]), h('span', null, CUR_FULL[c]), h('small', null, c))));
  };
  const away = e => { if (!wrap.contains(e.target)) close(); };
  const close = focus => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); if (focus) btn.focus({ preventScroll: true }); };
  btn.addEventListener('click', () => {
    if (!menu.hidden) return close();
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', away, true);
    menu.scrollIntoView({ block: 'nearest' });
    menu.querySelector('.on')?.focus({ preventScroll: true });
  });
  wrap.addEventListener('keydown', e => {
    if (menu.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(true); }   // closes the list, not the whole sheet
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...menu.children], i = all.indexOf(document.activeElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
  });
  paint(); wrap.append(btn, menu);
  return wrap;
}
/* your accounts as equal cards. none: also offer "None". off: an account id that cannot be picked here */
export function acctCards(value, onPick, { none = false, off = null } = {}) {
  const card = (id, emo, name, sub, on) => h('button', { type: 'button', class: 'pay-card' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on, disabled: (off !== null && String(id) === String(off)) || null, title: name, onclick: () => onPick(id) },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, emo), h('span', { class: 'pay-t' }, h('b', null, name), h('small', null, sub)));
  return h('div', { class: 'pay-cards', role: 'radiogroup' },
    cache.accounts.map(a => card(a.id, (ACCOUNT_KINDS[a.kind] || ACCOUNT_KINDS.other)[0], a.name, money(num(a.balance), a.currency), value != null && String(value) === String(a.id))),
    none ? card(null, '🚫', 'None', 'Not linked', value === null) : null);
}
export function input(props) { return h('input', Object.assign({ class: 'input' }, props)); }
export let fieldSeq = 0;
export function field(label, control) {
  if (!control.id) control.id = 'f' + (++fieldSeq);
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
}

/* other files can read these values, but only change them through here */
export const setFieldSeq = v => (fieldSeq = v);
