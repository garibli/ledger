/* Sign in, sign out, password and account. */
import { db } from './config.js';
import { booted, emptyCache, setBooted, setCache, setUser, ui, user } from './state.js';
import { $, h, shake } from './dom.js';
import { load, save } from './storage.js';
import { openAppearanceSheet, paintThemeButtons } from '../ui/theme.js';
import { aurora } from '../ui/mint.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { input } from '../ui/components.js';
import { buildNav, showView } from './nav.js';
import { refreshAll, refreshSeq, setDataReady, setRefreshSeq } from './data.js';
import { mountAskFab } from '../ask/chat.js';
import { welcome } from '../ui/welcome.js';
import { passForget } from '../pages/pass.js';

/* ══════════════════════════ auth ══════════════════════════ */
/* forgot password: Supabase emails a link; opening it signs you in and asks for a new password */
$('railUser').addEventListener('click', () => openAccountSheet());
$('btnForgot').addEventListener('click', async () => {
  const email = $('loginEmail').value.trim(), err = $('loginError'), note = $('loginNote'), btn = $('btnForgot');
  err.hidden = true; note.hidden = true;
  if (!email || !$('loginEmail').checkValidity()) { err.textContent = 'Type your email above first, then press Forgot password.'; err.hidden = false; $('loginEmail').focus(); return; }
  btn.disabled = true; btn.textContent = 'Sending…';
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: new URL('./', location.href).href });
  btn.disabled = false; btn.textContent = 'Forgot password?';
  if (error) { err.textContent = 'Could not send the email: ' + error.message; err.hidden = false; return; }
  note.textContent = 'If ' + email + ' has an account, a link to set a new password is on its way. Check your inbox (and spam).'; note.hidden = false;
});
/* set a new password: from the Account menu, or after opening the reset link */
export function openPasswordSheet(fromLink = false) {
  const mk = (id, label, ac) => {
    const inp = input({ type: 'password', id, autocomplete: ac, minlength: 8, placeholder: 'At least 8 characters' });
    const eye = h('button', { type: 'button', class: 'pw-eye', onclick: () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.textContent = show ? 'Hide' : 'Show'; } }, 'Show');
    return { inp, el: h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'pw-row' }, inp, eye)) };
  };
  const a = mk('pwNew', 'New password', 'new-password'), b = mk('pwAgain', 'Type it again', 'new-password');
  const bars = [h('i'), h('i'), h('i'), h('i')], word = h('span', { class: 'hint' });
  const score = v => (v.length >= 8) + (v.length >= 12) + (/[A-Z]/.test(v) && /[a-z]/.test(v)) + (/\d/.test(v) && /[^A-Za-z0-9]/.test(v));
  a.inp.addEventListener('input', () => {
    const v = a.inp.value, sc = v ? Math.max(1, score(v)) : 0, col = ['', 'var(--red)', 'var(--gold)', 'var(--accent)', 'var(--green)'][sc];
    bars.forEach((x, i) => x.style.background = i < sc ? col : '');
    word.textContent = !v ? '' : v.length < 8 ? 'Too short' : ['', 'Weak', 'OK', 'Good', 'Strong'][sc];
  });
  const err = h('div', { class: 'login-err', hidden: true });
  const save = h('button', { class: 'btn btn-primary', onclick: async () => {
    err.hidden = true;
    if (a.inp.value.length < 8) { err.textContent = 'Use at least 8 characters.'; err.hidden = false; return shake(a.inp); }
    if (a.inp.value !== b.inp.value) { err.textContent = 'The two passwords are not the same.'; err.hidden = false; return shake(b.inp); }
    save.disabled = true; save.textContent = 'Saving…';
    const { error } = await db.auth.updateUser({ password: a.inp.value });
    save.disabled = false; save.textContent = 'Save password';
    if (error) { err.textContent = /different from the old/i.test(error.message) ? 'That is your current password. Pick a new one.' : 'Could not change it: ' + error.message; err.hidden = false; return; }
    closeSheet(); toast('Password changed 🔑');
  } }, 'Save password');
  openSheet(fromLink ? 'Set a new password' : 'Change password', h('div', null,
    fromLink ? h('div', { class: 'hint box', style: { marginBottom: '16px' } }, 'You opened a reset link, so you are signed in as ' + (user?.email || '') + '. Choose a new password now.') : null,
    a.el, h('div', { class: 'pw-meter', 'aria-hidden': 'true', style: { marginTop: '-8px', marginBottom: '6px' } }, ...bars), h('div', { style: { minHeight: '20px', marginBottom: '10px' } }, word),
    b.el, err), { onOpen: () => a.inp.focus(), footer: h('div', { class: 'foot-row' }, save) });
}
/* a different person on this device: forget the last person's personal bits first (chat, limit, account picks) */
const PERSONAL_KEYS = ['ledger.askChat', 'ledger.dailyLimit', 'ledger.entryAcct', 'ledger.lastAcct', 'ledger.anAcct', 'ledger.anFilter', 'ledger.missions', 'ledger.trips', 'ledger.events', 'ledger.runway', 'ledger.pageCur', 'ledger.lens'];
function samePersonOrReset(u) {
  const prev = load('ledger.lastUser', null);
  save('ledger.lastUser', u.id);
  if (!prev || prev === u.id) return true;
  PERSONAL_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch { /* fine */ } });
  location.reload();            // start clean, with nothing of the last person in memory
  return false;
}
export const afterWelcome = fn => (welcome.active() ? setTimeout(() => afterWelcome(fn), 300) : fn());
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('loginEmail').value.trim(), password = $('loginPassword').value;
  const err = $('loginError'), btn = $('btnLogin');
  err.hidden = true;
  btn.disabled = true; btn.textContent = 'Signing in…';
  const { error } = await db.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Sign in';
  if (error) { err.textContent = "That email and password don't match. Check them and try again."; err.hidden = false; }
  else $('loginPassword').value = '';
});

export function enterApp(u) {
  if (!samePersonOrReset(u)) return;
  setUser(u);
  $('loginScreen').style.display = 'none';
  $('app').style.display = 'block';
  $('railUser').textContent = u.email;
  $('btnAccount').textContent = (u.email || '?').slice(0, 1).toUpperCase();
  if (!booted) { setBooted(true); buildNav(); }
  paintThemeButtons(); aurora.sync(); mountAskFab();
  welcome.start();
  showView(ui.view, { intro: false });
  refreshAll(true);
}
export function leaveApp() {
  setDataReady(false); setRefreshSeq(refreshSeq + 1);
  passForget();
  setUser(null);
  setCache(emptyCache());
  closeSheet(true);
  $('loginScreen').style.display = 'grid';
  $('app').style.display = 'none';
}

export function openAccountSheet() {
  openSheet('Your account', h('div', null,
    h('div', { class: 'hint box', style: { marginBottom: '16px' } }, 'Signed in as ' + (user?.email || '')),
    h('div', { class: 'field' }, h('button', { class: 'btn btn-ghost block', onclick: () => { closeSheet(); setTimeout(openAppearanceSheet, 60); } }, '🎨 Appearance and themes')),
    h('div', { class: 'field' }, h('button', { class: 'btn btn-ghost block', onclick: () => { closeSheet(); setTimeout(() => openPasswordSheet(false), 60); } }, '🔑 Change password')),
    h('button', { class: 'btn btn-ghost block', style: { color: 'var(--red)' }, onclick: () => { closeSheet(); db.auth.signOut(); } }, 'Sign out')));
}
