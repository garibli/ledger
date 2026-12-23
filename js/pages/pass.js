/* FD Pass page: the password vault. Nothing here is ever sent to Ask FD. */
import { PRIMARY, db } from '../core/config.js';
import { cache, ui, user } from '../core/state.js';
import { $, clear, h, shake } from '../core/dom.js';
import { todayStr } from '../core/dates.js';
import { load, save } from '../core/storage.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet, openSheetEl } from '../ui/sheet.js';
import { empty, field, pageHead } from '../ui/components.js';
import { beginView, paintPrimary } from '../core/nav.js';
import { stalePages } from '../core/data.js';
import { renderHome } from './home.js';
import { M_AREAS, paintNavBadge, renderMissions } from './missions.js';
import { renderCalendar } from './calendar.js';
import { copyText } from './trips.js';

/* ══════════════════════════ FD PASS ══════════════════════════
   Your password vault, encrypted on this device before anything is saved.
   How it works:
   · a random vault key (AES 256) encrypts every entry, with the entry's id bound in, so rows cannot be swapped
   · the vault key itself is locked with a key made from your master password (PBKDF2, SHA 256, 600,000 rounds)
   · Supabase only ever stores scrambled text. Nobody, not even you in the Table Editor, can read it there
   · the master password is never saved or sent anywhere. Forget it and the vault cannot be opened
   · it locks itself after 5 minutes without use, and when you sign out. Ask FD never sees it */
const PASS_CATS = ['General', 'Social', 'Work', 'Finance', 'Shopping', 'Gaming', 'Other'];
const PASS_COLORS = { General: '#7C8CF8', Social: '#F472B6', Work: '#38BDF8', Finance: '#22C08A', Shopping: '#F5A524', Gaming: '#A78BFA', Other: '#94A3B8' };
const PASS_LOCK_MS = 5 * 60 * 1000;
const PASS_ITER = 600000;
const PASS_AAD_KEY = 'fdpass-vault-key-v1';
const VAULT_SQL = `-- FD Finance: FD Pass vault. Run this once in Supabase, SQL Editor, New query.
-- Everything stored here is already encrypted on your device. Only you can see your rows.
create table if not exists public.vault_meta (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  salt text not null,
  iterations integer not null,
  wrapped_key text not null,
  wrap_iv text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.vault_items (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  iv text not null,
  data text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists vault_items_user on public.vault_items (user_id);
alter table public.vault_meta enable row level security;
alter table public.vault_items enable row level security;
drop policy if exists "vault meta is yours" on public.vault_meta;
create policy "vault meta is yours" on public.vault_meta
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "vault items are yours" on public.vault_items;
create policy "vault items are yours" on public.vault_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`;
const OLD_FDPASS_SQL = `select json_agg(p order by p.created_at)
from (
  select description, email, username, password, website_url, other_credential, category, created_at
  from public.passwords
) p;`;

const pass = { state: 'idle', meta: null, key: null, items: [], err: null, last: 0, q: '', cat: 'All', sheetEl: null, unlockErr: '' };

/* ── crypto ── */
const te = new TextEncoder(), td = new TextDecoder();
function b64(buf) { const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function passKek(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', te.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/* unlocks the vault key with a password. Throws if the password is wrong */
async function passUnwrapRaw(password, meta) {
  const kek = await passKek(password, unb64(meta.salt), meta.iterations);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(meta.wrap_iv), additionalData: te.encode(PASS_AAD_KEY) }, kek, unb64(meta.wrapped_key)));
}
async function passWrapRaw(password, raw) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await passKek(password, salt, PASS_ITER);
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(PASS_AAD_KEY) }, kek, raw);
  return { salt: b64(salt), iterations: PASS_ITER, wrapped_key: b64(wrapped), wrap_iv: b64(iv) };
}
const passImportKey = raw => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
async function passSeal(key, obj, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(id) }, key, te.encode(JSON.stringify(obj)));
  return { iv: b64(iv), data: b64(ct) };
}
async function passOpenRow(key, row) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.iv), additionalData: te.encode(row.id) }, key, unb64(row.data));
  return JSON.parse(td.decode(pt));
}
const PASS_FIELDS = ['description', 'email', 'username', 'password', 'website_url', 'other_credential', 'category', 'notes'];
const passClean = o => { const r = {}; PASS_FIELDS.forEach(k => { r[k] = o[k] == null ? '' : String(o[k]).trim(); }); if (!PASS_CATS.includes(r.category)) r.category = 'General'; return r; };
const newId = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

/* ── loading, unlocking, locking ── */
const isMissingVault = e => ['PGRST205', '42P01', 'PGRST106'].includes(e?.code) || /vault_(meta|items)/i.test(e?.message || '') && /(could not find|does not exist|schema cache)/i.test(e?.message || '');
async function passLoadMeta() {
  pass.state = 'loading'; pass.err = null;
  const { data, error } = await db.from('vault_meta').select('*').maybeSingle();
  if (error) { pass.state = isMissingVault(error) ? 'missing' : 'error'; pass.err = error.message; return; }
  pass.meta = data || null;
  pass.state = data ? 'locked' : 'new';
}
async function passFetchRows() {
  const { data, error } = await db.from('vault_items').select('id, iv, data, created_at, updated_at').order('created_at');
  if (error) throw error;
  return data || [];
}
async function passUnlock(password) {
  let raw;
  try { raw = await passUnwrapRaw(password, pass.meta); }
  catch { return 'Wrong master password'; }
  const key = await passImportKey(raw); raw.fill(0);
  let rows;
  try { rows = await passFetchRows(); } catch (e) { return 'Could not load the vault: ' + e.message; }
  const items = []; let bad = 0;
  for (const r of rows) { try { items.push({ ...passClean(await passOpenRow(key, r)), id: r.id, created_at: r.created_at, updated_at: r.updated_at }); } catch { bad++; } }
  pass.key = key; pass.items = items; pass.state = 'open'; pass.last = Date.now(); pass.unlockErr = '';
  if (bad) toast(bad + (bad === 1 ? ' entry' : ' entries') + ' could not be opened', 'error');
  return null;
}
async function passCreate(password) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const meta = await passWrapRaw(password, raw);
  const { error } = await db.from('vault_meta').insert([{ ...meta, user_id: user.id }]);
  if (error) { raw.fill(0); return 'Could not create the vault: ' + error.message; }
  pass.meta = { ...meta, user_id: user.id };
  pass.key = await passImportKey(raw); raw.fill(0);
  pass.items = []; pass.state = 'open'; pass.last = Date.now();
  return null;
}
function passLock(reason) {
  if (pass.state !== 'open') return;
  pass.key = null; pass.items = []; pass.state = pass.meta ? 'locked' : 'idle';
  if (pass.sheetEl && openSheetEl === pass.sheetEl) closeSheet(true);
  pass.sheetEl = null;
  if (ui.view === 'pass') renderPass(); else stalePages.add('pass');
  if (reason) toast(reason);
}
export function passForget() { if (pass.sheetEl && openSheetEl === pass.sheetEl) closeSheet(true); pass.sheetEl = null; pass.key = null; pass.items = []; pass.meta = null; pass.state = 'idle'; pass.q = ''; pass.cat = 'All'; }
/* lock after 5 minutes without use */
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { if (pass.state === 'open') pass.last = Date.now(); }, { passive: true, capture: true }));
const passIdleCheck = () => { if (pass.state === 'open' && Date.now() - pass.last > PASS_LOCK_MS) passLock('FD Pass locked after 5 minutes'); };
setInterval(passIdleCheck, 10000);
document.addEventListener('visibilitychange', passIdleCheck);

/* ── saving ── */
async function passSave(existing, obj) {
  const clean = passClean(obj), id = existing?.id || newId();
  const sealed = await passSeal(pass.key, clean, id);
  const now = new Date().toISOString();
  const { error } = existing
    ? await db.from('vault_items').update({ ...sealed, updated_at: now }).eq('id', id)
    : await db.from('vault_items').insert([{ id, ...sealed, user_id: user.id }]);
  if (error) throw error;
  const item = { ...clean, id, created_at: existing?.created_at || now, updated_at: now };
  pass.items = existing ? pass.items.map(x => x.id === id ? item : x) : [...pass.items, item];
  return item;
}
async function passDelete(item) {
  if (!confirm('Delete ' + item.description + ' from FD Pass? This cannot be undone.')) return;
  const { error } = await db.from('vault_items').delete().eq('id', item.id);
  if (error) return toast('Could not delete: ' + error.message, 'error');
  pass.items = pass.items.filter(x => x.id !== item.id);
  toast('Deleted'); renderPass();
}
const passSig = o => [o.description, o.email, o.username, o.password].map(v => (v || '').trim().toLowerCase()).join('\u0001');
async function passAddMany(list, onProgress) {
  const have = new Set(pass.items.map(passSig));
  const fresh = []; let dup = 0;
  list.forEach(o => { const c = passClean(o); if (!c.description && !c.password) return; if (!c.description) c.description = c.website_url || c.email || c.username || 'Untitled';
    const s = passSig(c); if (have.has(s)) { dup++; return; } have.add(s); fresh.push(c); });
  let done = 0;
  for (let i = 0; i < fresh.length; i += 40) {
    const chunk = fresh.slice(i, i + 40), rows = [], items = [];
    for (const c of chunk) { const id = newId(); rows.push({ id, ...(await passSeal(pass.key, c, id)), user_id: user.id }); items.push({ ...c, id, created_at: new Date().toISOString() }); }
    const { error } = await db.from('vault_items').insert(rows);
    if (error) throw Object.assign(error, { done });
    pass.items = [...pass.items, ...items]; done += chunk.length; onProgress?.(done, fresh.length);
  }
  return { added: done, dup };
}

/* ── helpers ── */
function passStrength(pw) {
  if (!pw) return { score: 0, label: '' };
  let pool = 0; if (/[a-z]/.test(pw)) pool += 26; if (/[A-Z]/.test(pw)) pool += 26; if (/\d/.test(pw)) pool += 10; if (/[^A-Za-z0-9]/.test(pw)) pool += 32;
  let bits = pw.length * Math.log2(Math.max(pool, 2));
  if (/^(.)\1+$/.test(pw) || /^(?:password|qwerty|123456|111111|abc123|letmein)/i.test(pw)) bits = Math.min(bits, 10);
  const score = bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { score, label: ['', 'Weak', 'Okay', 'Strong', 'Very strong'][score] };
}
function passGenerate(len = 20) {
  const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%&*?-_+=.'];
  const all = sets.join(''), r = n => { const a = new Uint32Array(1); const lim = Math.floor(0x100000000 / n) * n; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
  const out = sets.map(s => s[r(s.length)]);
  while (out.length < len) out.push(all[r(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = r(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}
async function passCopy(text, what) {
  if (!text) return;
  try { await navigator.clipboard.writeText(text); toast(what + ' copied'); }
  catch { toast('Could not copy. Your browser blocked it', 'error'); }
}
const passInitials = s => (s || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 2).toUpperCase() || '🔑';
const strengthBar = pw => { const st = passStrength(pw); return h('div', { class: 'pw-strength s' + st.score }, h('i'), h('i'), h('i'), h('i'), h('span', null, st.label)); };
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map(x => x.trim().toLowerCase());
  return rows.filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}
/* reads what you paste or upload: the old FDPass query result, a CSV export, or an FD Pass backup */
function passParseImport(text) {
  const t = text.trim();
  if (!t) return { error: 'Paste something first' };
  if (t[0] === '[' || t[0] === '{') {
    let j; try { j = JSON.parse(t); } catch { return { error: 'That looks like JSON, but it is not complete. Copy the whole cell again.' }; }
    if (j && j.fdpass_backup) return { backup: j };
    if (j && !Array.isArray(j) && Array.isArray(j.json_agg)) j = j.json_agg;
    if (Array.isArray(j) && j.length === 1 && Array.isArray(j[0]?.json_agg)) j = j[0].json_agg;
    if (!Array.isArray(j)) return { error: 'Could not find a list of entries in that' };
    return { list: j.map(passFromAny) };
  }
  const rows = parseCsv(t);
  if (!rows.length) return { error: 'Could not read that. Paste the query result or a CSV file' };
  return { list: rows.map(passFromAny) };
}
const passFromAny = o => ({ description: o.description ?? o.name ?? o.title ?? '', email: o.email ?? '', username: o.username ?? o.login ?? '', password: o.password ?? '',
  website_url: o.website_url ?? o.url ?? o.website ?? '', other_credential: o.other_credential ?? o.other ?? '', category: o.category ?? 'General', notes: o.notes ?? o.note ?? '' });

/* ── the page ── */
export function renderPass() {
  const root = beginView('pass');
  const open = pass.state === 'open';
  PRIMARY.pass = { label: 'Password', onclick: () => open ? openPassSheet() : $('passPw')?.focus() };
  root.appendChild(pageHead('pass', open ? PRIMARY.pass : null, open ? h('button', { class: 'btn btn-ghost sm', onclick: () => passLock() }, '🔒 Lock') : null));
  paintPrimary();

  if (!window.isSecureContext || !crypto?.subtle) {
    root.appendChild(h('div', { class: 'pw-lockbox' }, h('div', { class: 'pw-lock-ico', 'aria-hidden': 'true' }, '⚠️'), h('h2', null, 'FD Pass needs a secure link'),
      h('p', null, 'Open FD Finance from its https:// address. Browsers only allow encryption on secure pages.')));
    return;
  }
  if (pass.state === 'idle') { passLoadMeta().then(() => { if (ui.view === 'pass') renderPass(); }); }
  if (pass.state === 'idle' || pass.state === 'loading') { root.appendChild(h('div', { class: 'pw-lockbox' }, h('div', { class: 'spinner' }), h('p', { class: 'hint' }, 'Opening FD Pass…'))); return; }
  if (pass.state === 'error') { root.appendChild(h('div', { class: 'hint box' }, '⚠️ ' + pass.err, h('button', { class: 'btn btn-soft sm', style: { marginLeft: '10px' }, onclick: () => { pass.state = 'idle'; renderPass(); } }, 'Try again'))); return; }
  if (pass.state === 'missing') {
    root.appendChild(h('div', { class: 'pw-lockbox' },
      h('div', { class: 'pw-lock-ico', 'aria-hidden': 'true' }, '🔐'),
      h('h2', null, 'Set up FD Pass'),
      h('p', null, 'Run the vault setup once in Supabase. It adds two tables that only ever hold encrypted data.'),
      h('div', { class: 'filter-line', style: { justifyContent: 'center' } },
        h('button', { class: 'btn btn-primary', onclick: openPassSetupSheet }, 'Show me how'),
        h('button', { class: 'btn btn-ghost', onclick: () => copyText(VAULT_SQL) }, 'Copy SQL'))));
    return;
  }
  if (pass.state === 'new' || pass.state === 'locked') { root.appendChild(passGate()); return; }

  /* open */
  const q = pass.q.trim().toLowerCase();
  const counts = Object.fromEntries(PASS_CATS.map(c => [c, pass.items.filter(x => x.category === c).length]));
  const shown = pass.items.filter(x => (pass.cat === 'All' || x.category === pass.cat) &&
    (!q || [x.description, x.email, x.username, x.website_url, x.notes].some(v => (v || '').toLowerCase().includes(q))))
    .sort((a, b) => (a.description || '').localeCompare(b.description || '', undefined, { sensitivity: 'base' }));
  const search = h('input', { class: 'input pw-search', type: 'search', placeholder: 'Search your vault', value: pass.q, 'aria-label': 'Search FD Pass', autocomplete: 'off', spellcheck: 'false' });
  const grid = h('div', { class: 'pw-grid' });
  const paintGrid = () => {
    const qq = pass.q.trim().toLowerCase();
    clear(grid);
    const list = pass.items.filter(x => (pass.cat === 'All' || x.category === pass.cat) && (!qq || [x.description, x.email, x.username, x.website_url, x.notes].some(v => (v || '').toLowerCase().includes(qq))))
      .sort((a, b) => (a.description || '').localeCompare(b.description || '', undefined, { sensitivity: 'base' }));
    countEl.textContent = list.length + (list.length === 1 ? ' entry' : ' entries');
    if (!list.length) grid.appendChild(empty('🔍', pass.items.length ? 'Nothing matches. Try another word or category.' : 'Your vault is empty.'));
    list.forEach(x => grid.appendChild(passCard(x)));
  };
  const countEl = h('div', { class: 'pw-count' });
  search.addEventListener('input', () => { pass.q = search.value; paintGrid(); });
  const tabs = h('div', { class: 'pw-tabs', role: 'tablist' }, ['All', ...PASS_CATS].filter(c => c === 'All' || counts[c]).map(c =>
    h('button', { type: 'button', role: 'tab', class: 'pill' + (pass.cat === c ? ' on' : ''), 'aria-selected': pass.cat === c, onclick: () => { pass.cat = c; renderPass(); } },
      c === 'All' ? null : h('i', { class: 'pw-dot', style: { background: PASS_COLORS[c] } }), c, h('span', { class: 'pw-n' }, String(c === 'All' ? pass.items.length : counts[c])))));
  if (!pass.items.length) {
    root.appendChild(h('div', { class: 'pw-lockbox wide' },
      h('div', { class: 'pw-lock-ico', 'aria-hidden': 'true' }, '🗝️'),
      h('h2', null, 'Your vault is open and empty'),
      h('p', null, 'Bring your passwords over from the old FDPass, or add your first one.'),
      h('div', { class: 'filter-line', style: { justifyContent: 'center' } },
        h('button', { class: 'btn btn-primary', onclick: openPassImportSheet }, 'Import from old FDPass'),
        h('button', { class: 'btn btn-ghost', onclick: () => openPassSheet() }, 'Add a password'))));
  } else {
    root.appendChild(h('div', { class: 'pw-tools' }, search, countEl));
    root.appendChild(tabs);
    root.appendChild(grid);
    paintGrid();
  }
  root.appendChild(h('div', { class: 'pw-foot' },
    h('span', null, '🔒 Encrypted on this device. Locks after 5 minutes without use.'),
    h('div', { class: 'filter-line' },
      h('button', { class: 'btn btn-ghost sm', onclick: openPassImportSheet }, 'Import'),
      h('button', { class: 'btn btn-ghost sm', onclick: passBackup }, 'Download backup'),
      h('button', { class: 'btn btn-ghost sm', onclick: openPassChangeSheet }, 'Change master password'))));
}
function passGate() {
  const isNew = pass.state === 'new';
  const pw = h('input', { class: 'input pw-master', id: 'passPw', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: isNew ? 'Choose a master password' : 'Master password', 'aria-label': 'Master password' });
  const pw2 = isNew ? h('input', { class: 'input pw-master', type: 'password', autocomplete: 'off', placeholder: 'Type it again', 'aria-label': 'Type the master password again' }) : null;
  const meter = h('div');
  const agree = isNew ? h('input', { type: 'checkbox', id: 'passAgree' }) : null;
  const err = h('div', { class: 'pw-err', role: 'alert' }, pass.unlockErr || '');
  const eye = h('button', { type: 'button', class: 'pw-eye', 'aria-label': 'Show password', onclick: () => { const t = pw.type === 'password' ? 'text' : 'password'; pw.type = t; if (pw2) pw2.type = t; } }, '👁');
  const go = h('button', { class: 'btn btn-primary block' }, isNew ? 'Create my vault' : 'Unlock');
  const submit = async () => {
    err.textContent = '';
    const v = pw.value;
    if (isNew) {
      if (v.length < 10) { err.textContent = 'Use at least 10 characters. A few random words work well.'; return shake(pw); }
      if (passStrength(v).score < 3) { err.textContent = 'Make it a bit stronger: longer, or mix in numbers and symbols.'; return shake(pw); }
      if (v !== pw2.value) { err.textContent = 'The two passwords are not the same.'; return shake(pw2); }
      if (!agree.checked) { err.textContent = 'Please tick the box to confirm you understand.'; return; }
    } else if (!v) return shake(pw);
    go.disabled = true; go.textContent = isNew ? 'Creating…' : 'Unlocking…';
    await new Promise(r => setTimeout(r, 30));
    const e = isNew ? await passCreate(v) : await passUnlock(v);
    pw.value = ''; if (pw2) pw2.value = '';
    if (e) { pass.unlockErr = e; go.disabled = false; go.textContent = isNew ? 'Create my vault' : 'Unlock'; err.textContent = e; shake(pw); pw.focus(); return; }
    pass.unlockErr = '';
    if (isNew) toast('Your vault is ready');
    renderPass();
  };
  go.addEventListener('click', submit);
  [pw, pw2].forEach(x => x?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }));
  if (isNew) { pw.addEventListener('input', () => { clear(meter); if (pw.value) meter.appendChild(strengthBar(pw.value)); }); }
  const box = h('div', { class: 'pw-lockbox' },
    h('div', { class: 'pw-lock-ico', 'aria-hidden': 'true' }, isNew ? '🗝️' : '🔒'),
    h('h2', null, isNew ? 'Create your master password' : 'FD Pass is locked'),
    h('p', null, isNew ? 'It encrypts every password on this device before saving. It is separate from your FD Finance login.' : 'Enter your master password to open your vault.'),
    h('div', { class: 'pw-master-wrap' }, pw, eye), pw2, meter,
    isNew ? h('label', { class: 'pw-agree', for: 'passAgree' }, agree, h('span', null, 'I understand that ', h('b', null, 'nobody can reset this password'), '. If I forget it, my vault cannot be opened.')) : null,
    err, go,
    h('p', { class: 'pw-small' }, isNew ? 'Tip: four random words that you pick yourself are strong and easy to remember. Never use an example you have seen somewhere.' : 'Locks itself after 5 minutes without use.'));
  requestAnimationFrame(() => { if (ui.view === 'pass' && !document.querySelector('.sheet.open, .sheet-wrap.open')) pw.focus({ preventScroll: true }); });
  return box;
}
function passField(icon, label, value, { secret = false, link = false } = {}) {
  if (!value) return null;
  let shown = !secret;
  const val = h('span', { class: 'pw-val' + (secret ? ' secret' : '') }, secret ? '••••••••••••' : value);
  let timer = null;
  const eye = secret ? h('button', { type: 'button', class: 'pw-ic', 'aria-label': 'Show ' + label, title: 'Show', onclick: e => {
    e.stopPropagation(); shown = !shown; val.textContent = shown ? value : '••••••••••••'; val.classList.toggle('secret', !shown);
    clearTimeout(timer); if (shown) timer = setTimeout(() => { shown = false; val.textContent = '••••••••••••'; val.classList.add('secret'); }, 20000);
  } }, '👁') : null;
  const safeLink = link && /^https?:\/\//i.test(value) ? value : link && /^[\w.-]+\.[a-z]{2,}/i.test(value) ? 'https://' + value : null;
  return h('div', { class: 'pw-row' },
    h('span', { class: 'pw-ri', 'aria-hidden': 'true', title: label }, icon),
    safeLink ? h('a', { class: 'pw-val', href: safeLink, target: '_blank', rel: 'noopener noreferrer' }, value) : val,
    eye,
    h('button', { type: 'button', class: 'pw-ic', 'aria-label': 'Copy ' + label, title: 'Copy', onclick: e => { e.stopPropagation(); passCopy(value, label); } }, '⧉'));
}
function passCard(x) {
  const c = PASS_COLORS[x.category] || PASS_COLORS.Other;
  return h('div', { class: 'pw-card', style: { '--c': c } },
    h('div', { class: 'pw-head' },
      h('div', { class: 'pw-badge', 'aria-hidden': 'true' }, passInitials(x.description)),
      h('div', { class: 'pw-title' }, h('b', null, x.description), h('span', { class: 'pw-cat' }, x.category)),
      h('button', { type: 'button', class: 'pw-ic', 'aria-label': 'Edit ' + x.description, title: 'Edit', onclick: () => openPassSheet(x) }, '✎'),
      h('button', { type: 'button', class: 'pw-ic danger', 'aria-label': 'Delete ' + x.description, title: 'Delete', onclick: () => passDelete(x) }, '🗑')),
    passField('✉', 'Email', x.email),
    passField('👤', 'Username', x.username),
    passField('🔑', 'Password', x.password, { secret: true }),
    passField('🌐', 'Website', x.website_url, { link: true }),
    passField('🏷', 'Other credential', x.other_credential, { secret: true }),
    x.notes ? h('div', { class: 'pw-notes' }, x.notes) : null);
}

/* ── sheets ── */
/* sheets that show vault data: they close by themselves when the vault locks */
function passSheet(title, body, opts = {}) { openSheet(title, body, opts); pass.sheetEl = openSheetEl; }
function openPassSheet(existing = null) {
  if (pass.state !== 'open') return;
  const f = passClean(existing || { category: pass.cat !== 'All' ? pass.cat : 'General' });
  const inp = (k, ph, type = 'text') => { const el = h('input', { class: 'input', type, value: f[k], placeholder: ph, autocomplete: type === 'password' ? 'new-password' : 'off', spellcheck: 'false' }); el.addEventListener('input', () => { f[k] = el.value; }); return el; };
  const desc = inp('description', 'Netflix, Microsoft, Bank…');
  const pw = inp('password', 'Password', 'password');
  const meter = h('div', { class: 'pw-meter-slot' }, f.password ? strengthBar(f.password) : null);
  pw.addEventListener('input', () => { clear(meter); if (pw.value) meter.appendChild(strengthBar(pw.value)); });
  const eye = h('button', { type: 'button', class: 'btn btn-ghost sm', onclick: () => { pw.type = pw.type === 'password' ? 'text' : 'password'; eye.textContent = pw.type === 'password' ? 'Show' : 'Hide'; } }, 'Show');
  const gen = h('button', { type: 'button', class: 'btn btn-soft sm', onclick: () => { pw.value = f.password = passGenerate(20); pw.type = 'text'; eye.textContent = 'Hide'; clear(meter); meter.appendChild(strengthBar(pw.value)); } }, '🎲 Generate');
  const other = inp('other_credential', 'PIN, security answer, recovery code…', 'password');
  const notes = h('textarea', { class: 'textarea', maxlength: 2000, placeholder: 'Optional', value: f.notes }); notes.addEventListener('input', () => { f.notes = notes.value; });
  const cats = h('div', { class: 'pill-grid' });
  const paintCats = () => { clear(cats); PASS_CATS.forEach(c => cats.appendChild(h('button', { type: 'button', class: 'pill' + (f.category === c ? ' on' : ''), onclick: () => { f.category = c; paintCats(); } }, h('i', { class: 'pw-dot', style: { background: PASS_COLORS[c] } }), c))); };
  paintCats();
  const save = h('button', { class: 'btn btn-primary' }, existing ? 'Save changes' : 'Save to vault');
  save.addEventListener('click', async () => {
    if (!f.description.trim()) return shake(desc);
    if (!f.password) return shake(pw);
    if (pass.state !== 'open') return toast('FD Pass locked. Unlock and try again', 'error');
    save.disabled = true; save.textContent = 'Encrypting…';
    try { await passSave(existing, f); closeSheet(); toast(existing ? 'Saved' : 'Added to FD Pass'); renderPass(); }
    catch (e) { toast('Could not save: ' + e.message, 'error'); save.disabled = false; save.textContent = existing ? 'Save changes' : 'Save to vault'; }
  });
  passSheet(existing ? 'Edit ' + existing.description : 'New password', h('div', null,
    field('Name', desc),
    h('div', { class: 'ev-dt' }, field('Email', inp('email', 'account@email.com', 'email')), field('Username', inp('username', 'Username'))),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Password'), h('div', { class: 'pw-pass-row' }, pw, eye, gen), meter),
    field('Website', inp('website_url', 'https://')),
    field('Other credential', other),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Category'), cats),
    field('Notes', notes)),
    { onOpen: () => { if (!existing) desc.focus(); }, footer: h('div', { class: 'foot-row' }, existing ? h('button', { type: 'button', class: 'btn btn-ghost danger', onclick: () => { closeSheet(); passDelete(existing); } }, 'Delete') : null, save) });
}
function openPassImportSheet() {
  if (pass.state !== 'open') return;
  const box = h('textarea', { class: 'textarea pw-import', placeholder: 'Paste the result here', spellcheck: 'false', autocomplete: 'off' });
  const file = h('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', class: 'pw-file' });
  file.addEventListener('change', async () => { const f = file.files?.[0]; if (f) { box.value = await f.text(); file.value = ''; check(); } });
  const backupPw = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: 'Master password of that backup' });
  const bpWrap = field('This is an FD Pass backup. Its master password', backupPw); bpWrap.hidden = true;
  const status = h('div', { class: 'hint' });
  const check = () => { const r = passParseImport(box.value); bpWrap.hidden = !r.backup; status.textContent = r.error && box.value.trim() ? r.error : r.list ? r.list.length + ' entries found, ready to encrypt.' : r.backup ? (r.backup.items?.length || 0) + ' encrypted entries in this backup.' : ''; };
  box.addEventListener('input', check);
  const go = h('button', { class: 'btn btn-primary' }, 'Encrypt and import');
  go.addEventListener('click', async () => {
    const r = passParseImport(box.value);
    if (r.error) { status.textContent = r.error; return shake(box); }
    go.disabled = true;
    try {
      let list = r.list;
      if (r.backup) {
        if (!backupPw.value) { go.disabled = false; return shake(backupPw); }
        let raw; try { raw = await passUnwrapRaw(backupPw.value, r.backup.meta); } catch { go.disabled = false; status.textContent = 'Wrong password for that backup.'; return shake(backupPw); }
        const k = await passImportKey(raw); raw.fill(0);
        list = []; for (const row of r.backup.items || []) { try { list.push(await passOpenRow(k, row)); } catch { /* skip broken */ } }
      }
      go.textContent = 'Encrypting…';
      const res = await passAddMany(list, (d, n) => { go.textContent = 'Encrypting ' + d + ' of ' + n + '…'; });
      box.value = ''; closeSheet();
      toast('Imported ' + res.added + (res.dup ? ', skipped ' + res.dup + ' already in the vault' : ''));
      renderPass();
    } catch (e) { go.disabled = false; go.textContent = 'Encrypt and import'; status.textContent = 'Stopped after ' + (e.done || 0) + ': ' + e.message; }
  });
  passSheet('Import passwords', h('div', null,
    h('div', { class: 'hint box' }, h('b', null, 'From the old FDPass: '), 'open that project in Supabase (press Resume if it is paused), go to SQL Editor, New query, paste this and Run. Click the result cell, copy all of it, and paste it below.'),
    h('pre', { class: 'm-sql', style: { marginTop: '10px' } }, OLD_FDPASS_SQL),
    h('div', { class: 'filter-line', style: { margin: '8px 0 16px' } }, h('button', { class: 'btn btn-ghost sm', onclick: () => copyText(OLD_FDPASS_SQL) }, 'Copy query'),
      h('label', { class: 'btn btn-ghost sm pw-file-btn' }, 'Or choose a CSV or backup file', file)),
    box, status, bpWrap,
    h('div', { class: 'hint', style: { marginTop: '10px' } }, 'Everything is encrypted here before it is uploaded. Entries already in your vault are skipped.')),
    { footer: h('div', { class: 'foot-row' }, go), onOpen: () => box.focus() });
}
async function passBackup() {
  if (pass.state !== 'open') return;
  try {
    const items = await passFetchRows();
    const { salt, iterations, wrapped_key, wrap_iv } = pass.meta;
    const blob = new Blob([JSON.stringify({ fdpass_backup: 1, exported_at: new Date().toISOString(), note: 'Encrypted. Opens only with the master password you had when you made it.', meta: { salt, iterations, wrapped_key, wrap_iv }, items }, null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'fd-pass-backup-' + todayStr() + '.json' });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Encrypted backup downloaded');
  } catch (e) { toast('Could not make a backup: ' + e.message, 'error'); }
}
function openPassChangeSheet() {
  if (pass.state !== 'open') return;
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: 'Current master password' });
  const nw = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: 'New master password' });
  const nw2 = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: 'Type the new one again' });
  const meter = h('div'); nw.addEventListener('input', () => { clear(meter); if (nw.value) meter.appendChild(strengthBar(nw.value)); });
  const err = h('div', { class: 'pw-err', role: 'alert' });
  const go = h('button', { class: 'btn btn-primary' }, 'Change master password');
  go.addEventListener('click', async () => {
    err.textContent = '';
    if (nw.value.length < 10 || passStrength(nw.value).score < 3) { err.textContent = 'The new password needs at least 10 characters and should be strong.'; return shake(nw); }
    if (nw.value !== nw2.value) { err.textContent = 'The new passwords are not the same.'; return shake(nw2); }
    go.disabled = true; go.textContent = 'Changing…';
    let raw; try { raw = await passUnwrapRaw(cur.value, pass.meta); } catch { go.disabled = false; go.textContent = 'Change master password'; err.textContent = 'Your current master password is wrong.'; return shake(cur); }
    const meta = await passWrapRaw(nw.value, raw); raw.fill(0);
    /* one row changes, so it either all works or nothing changes. Your entries stay as they are */
    const { error } = await db.from('vault_meta').update({ ...meta, updated_at: new Date().toISOString() }).eq('user_id', user.id);
    if (error) { go.disabled = false; go.textContent = 'Change master password'; err.textContent = 'Could not save: ' + error.message; return; }
    pass.meta = { ...pass.meta, ...meta };
    closeSheet(); toast('Master password changed. Old backups still open with the old one');
  });
  passSheet('Change master password', h('div', null, field('Current', cur), field('New', nw), meter, field('Again', nw2), err,
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'Your entries are not re-encrypted, only the key that opens them, so this is instant and safe.')),
    { footer: h('div', { class: 'foot-row' }, go), onOpen: () => cur.focus() });
}
function openPassSetupSheet() {
  openSheet('Set up FD Pass', h('div', null,
    h('ol', { class: 'm-steps-howto' }, h('li', null, 'Open your FDFinance project on supabase.com.'), h('li', null, 'Go to SQL Editor and click New query.'), h('li', null, 'Paste the text below and press Run.')),
    h('pre', { class: 'm-sql' }, VAULT_SQL),
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'This adds two tables. They only ever hold encrypted data, and only you can see your rows.')),
    { footer: h('div', { class: 'foot-row' },
      h('button', { class: 'btn btn-ghost', onclick: () => copyText(VAULT_SQL) }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async () => { closeSheet(); await passLoadMeta(); renderPass(); toast(pass.state === 'missing' ? 'Not there yet. Run the SQL, then try again' : 'FD Pass is ready', pass.state === 'missing' ? 'error' : 'ok'); } }, 'I ran it')) });
}

export const MISSIONS_SQL = `-- FD Finance: missions table. Run this once in Supabase, SQL Editor, New query.
create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  notes text,
  area text not null default 'personal',
  priority smallint not null default 2,
  status text not null default 'todo',
  due_date date,
  due_time time,
  repeat text,
  steps jsonb not null default '[]'::jsonb,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists missions_user_due on public.missions (user_id, due_date);
alter table public.missions enable row level security;
drop policy if exists "missions are yours" on public.missions;
create policy "missions are yours" on public.missions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`;

export let mStore = 'db', mLoadErr = null;
export const mUi = {
  view: load('ledger.mView', 'list'), area: 'all', q: '', showDone: load('ledger.mShowDone', false), doneLimit: 15,
  month: todayStr().slice(0, 7), day: todayStr(), openSteps: new Set(), flash: null, refocusQuick: false,
};

export function uid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}
const isMissingTable = e => ['PGRST205', '42P01', 'PGRST106'].includes(e?.code) || /missions/i.test(e?.message || '') && /(could not find|does not exist|schema cache)/i.test(e?.message || '');
export const localMissions = () => load('ledger.missions', []);
function saveLocalMissions() { save('ledger.missions', cache.missions); }

export async function loadMissions() {
  let res;
  try { res = await db.from('missions').select('*').order('created_at'); }
  catch (e) { res = { error: { message: e?.message || 'network error' } }; }
  if (res.error) {
    if (isMissingTable(res.error)) { mStore = 'local'; mLoadErr = null; cache.missions = localMissions(); }
    else { mLoadErr = res.error.message; if (mStore === 'local') cache.missions = localMissions(); }
    return;
  }
  mStore = 'db'; mLoadErr = null;
  cache.missions = (res.data || []).map(normMission);
}
function normMission(m) {
  return { ...m, steps: Array.isArray(m.steps) ? m.steps : [], priority: Number(m.priority) || 2, due_time: m.due_time ? String(m.due_time).slice(0, 5) : null, area: M_AREAS[m.area] ? m.area : 'other' };
}
const dbRow = m => { const r = { ...m }; if (r.due_time === '') r.due_time = null; return r; };

/* every change shows at once, then is saved. If saving fails it is undone and you are told. */
export async function mInsert(rows) {
  const now = new Date().toISOString();
  rows = rows.map(r => normMission({ created_at: now, updated_at: now, status: 'todo', priority: 2, steps: [], ...r, id: r.id || uid() }));
  cache.missions.push(...rows); missionsChanged();
  if (mStore === 'local') { saveLocalMissions(); return rows; }
  const { error } = await db.from('missions').insert(rows.map(r => dbRow({ ...r, user_id: user.id })));
  if (error) {
    const ids = new Set(rows.map(r => r.id));
    cache.missions = cache.missions.filter(m => !ids.has(m.id)); missionsChanged();
    toast('Could not save: ' + error.message, 'error'); return null;
  }
  return rows;
}
export async function mPatch(id, patch) {
  const m = cache.missions.find(x => x.id === id); if (!m) return false;
  const before = { ...m };
  const full = { ...patch, updated_at: new Date().toISOString() };
  Object.assign(m, normMission({ ...m, ...full })); missionsChanged();
  if (mStore === 'local') { saveLocalMissions(); return true; }
  const { error } = await db.from('missions').update(dbRow(full)).eq('id', id);
  if (error) { Object.assign(m, before); missionsChanged(); toast('Could not save: ' + error.message, 'error'); return false; }
  return true;
}
export async function mDelete(ids) {
  ids = [].concat(ids);
  const gone = cache.missions.filter(m => ids.includes(m.id));
  cache.missions = cache.missions.filter(m => !ids.includes(m.id)); missionsChanged();
  if (mStore === 'local') { saveLocalMissions(); return gone; }
  const { error } = await db.from('missions').delete().in('id', ids);
  if (error) { cache.missions.push(...gone); missionsChanged(); toast('Could not delete: ' + error.message, 'error'); return null; }
  return gone;
}
export function missionsChanged() {
  renderMissions({ quiet: true }); paintNavBadge();
  if (ui.view === 'home') renderHome(); else stalePages.add('home');
  if (ui.view === 'calendar') renderCalendar(); else stalePages.add('calendar');
}

export async function moveLocalMissionsUp(btn) {
  const rows = localMissions();
  if (!rows.length) return;
  btn.disabled = true; btn.textContent = 'Moving…';
  const { error } = await db.from('missions').insert(rows.map(r => dbRow({ ...normMission(r), user_id: user.id })));
  if (error) { btn.disabled = false; btn.textContent = 'Try again'; return toast('Could not move them: ' + error.message, 'error'); }
  save('ledger.missions', []);
  toast('Moved ' + rows.length + (rows.length === 1 ? ' mission' : ' missions') + ' to your account');
  await loadMissions(); missionsChanged();
}
