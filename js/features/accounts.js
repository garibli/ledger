/* Accounts and balances. */
import { ACCOUNT_KINDS, SYM, db } from '../core/config.js';
import { cache, user } from '../core/state.js';
import { clear, h, shake } from '../core/dom.js';
import { hasNumber, money, num, parseAmount, signed } from '../core/format.js';
import { load, save } from '../core/storage.js';
import { conv } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { curPicker, emojiFor, field, input, seg } from '../ui/components.js';
import { refreshAll, renderAll } from '../core/data.js';
import { EXP_CURS } from '../pages/expenses.js';
import { renderNetWorth } from '../pages/net-worth.js';
import { shortDate } from '../analysis/range.js';
import { copyText } from '../pages/trips.js';

export function openAddAccountSheet() {
  let kind = 'bank', cur = 'AZN';
  const name = input({ type: 'text', maxlength: 60, placeholder: 'ABB card' });
  const bal = input({ type: 'text', inputmode: 'decimal', placeholder: '0.00' });
  const note = input({ type: 'text', maxlength: 120, placeholder: 'What it is for' });
  const kinds = h('div', { class: 'pill-grid' });
  const paint = () => { clear(kinds); Object.entries(ACCOUNT_KINDS).forEach(([k, [e, l]]) => kinds.appendChild(h('button', { type: 'button', class: 'pill' + (kind === k ? ' on' : ''), onclick: () => { kind = k; paint(); } }, h('span', { class: 'emo' }, e), l))); };
  paint();
  const btn = h('button', { class: 'btn btn-primary block' }, 'Add account');
  btn.addEventListener('click', async () => {
    if (!name.value.trim()) return shake(name);
    btn.disabled = true;
    const { error } = await db.from('accounts').insert([{ user_id: user.id, name: name.value.trim(), kind, balance: parseAmount(bal.value), currency: cur, note: note.value.trim() || null, sort_order: cache.accounts.length }]);
    btn.disabled = false;
    if (error) return toast('Could not save: ' + error.message, 'error');
    closeSheet(); toast('Account added'); refreshAll();
  });
  openSheet('Add an account', h('div', null,
    field('Name', name),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Kind'), kinds),
    h('div', { class: 'field-row' }, field('Balance', bal), h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Currency'),
      curPicker(EXP_CURS, cur, v => { cur = v; }))),
    field('Note', note)), { onOpen: () => name.focus(), footer: btn });
}

/* ══════════════════════════ ACTIONS ══════════════════════════ */
/* ── cash and bank: entries can move a balance ── */
export const acctById = id => id == null ? null : cache.accounts.find(a => String(a.id) === String(id)) || null;
/* does the expenses table have the account columns? null when there is nothing to tell by */
export const acctCol = () => cache.entries.length ? ('account_id' in cache.entries[0]) : null;
/* how much a balance moves: income adds, an expense takes away, in the account's own currency */
export function acctDelta(type, amount, cur, acctCur) {
  const v = cur === acctCur ? amount : conv(amount, cur, acctCur);
  if (!Number.isFinite(v)) return null;
  return Math.round((type === 'income' ? v : -v) * 100) / 100;
}
/* the account an entry moved, and by how much */
export function entryLink(e) {
  if (e.account_id != null && e.account_id !== '') return { a: String(e.account_id), v: num(e.account_amount) };
  const m = load('ledger.entryAcct', {});
  return m[e.id] || null;
}
/* Safe balances: supabase/safe-balances.sql adds functions that save an entry and move the balance in ONE step.
   bookMode 'db' = they are there, 'old' = not yet (the app then does it in two steps, like before) */
export let bookMode = 'idle';
const noBookFn = e => e?.code === 'PGRST202' || /could not find the function/i.test(e?.message || '');
export async function checkBook() {
  if (bookMode === 'db') return;
  try { const { error } = await db.rpc('fd_version'); if (!error) bookMode = 'db'; else if (noBookFn(error)) bookMode = 'old'; } catch { /* offline: ask again next time */ }
}
export async function book(fn, args) {
  if (bookMode === 'old') return { missing: true };
  let r;
  try { r = await db.rpc(fn, args); } catch (e) { r = { error: { message: e?.message || 'network error' } }; }
  if (r.error && noBookFn(r.error)) { bookMode = 'old'; return { missing: true }; }
  if (r.error) return { error: r.error };
  bookMode = 'db';
  const list = Array.isArray(r.data) ? r.data : r.data?.balances || [];
  list.forEach(x => { const a = acctById(x.id); if (a) { a.balance = Number(x.balance); a.updated_at = new Date().toISOString(); } });
  return { data: r.data, balances: list };
}
export const balanceNotes = list => (list || []).map(x => { const a = acctById(x.id); return a ? a.name + ' is now ' + money(num(x.balance), a.currency) : null; }).filter(Boolean).join('. ');
/* before the account columns existed, the link was only kept on this device: write it into the entry first */
export async function linkUp(e) {
  if (e.account_id != null && e.account_id !== '') return;
  const l = entryLink(e); if (!l) return;
  const { error } = await db.from('entries').update({ account_id: String(l.a), account_amount: l.v }).eq('id', e.id);
  if (!error) dropLocalLink(e.id);
}
export function dropLocalLink(id) { const m = load('ledger.entryAcct', {}); if (m[id]) { delete m[id]; save('ledger.entryAcct', m); } }
export async function moveBalance(id, delta) {
  const a = acctById(id);
  if (!a || !Number.isFinite(delta)) return null;
  const r = await book('fd_move', { p_id: String(a.id), p_delta: delta });
  if (!r.missing) {
    if (r.error || !r.balances.length) { toast(a.name + ' could not be updated: ' + (r.error?.message || 'it no longer exists'), 'error'); return null; }
    return num(a.balance);
  }
  /* two steps: read the balance as it is now (another device may have changed it), then write */
  const { data: live } = await db.from('accounts').select('balance').eq('id', a.id).maybeSingle();
  const from = live && live.balance != null ? num(live.balance) : num(a.balance);
  const nb = Math.round((from + delta) * 100) / 100, now = new Date().toISOString();
  const { error } = await db.from('accounts').update({ balance: nb, updated_at: now }).eq('id', a.id);
  if (error) { toast('Saved, but ' + a.name + ' could not be updated: ' + error.message, 'error'); return null; }
  a.balance = nb; a.updated_at = now;
  return nb;
}
export async function removeEntry(e) {
  const link = entryLink(e), a = link ? acctById(link.a) : null;
  const back = a && link.v ? ' ' + money(Math.abs(link.v), a.currency) + (link.v < 0 ? ' goes back to ' : ' comes off ') + a.name + '.' : '';
  if (!confirm('Delete this entry?' + back + ' This cannot be undone.')) return;
  if (bookMode !== 'old') await linkUp(e);
  const r = await book('fd_delete_entry', { p_id: String(e.id) });
  if (!r.missing) {
    if (r.error) return toast('Could not delete: ' + r.error.message, 'error');
    dropLocalLink(e.id);
    const n = balanceNotes(r.balances);
    toast(r.data?.gone ? 'It was already deleted' : 'Deleted' + (n ? '. ' + n : '')); return refreshAll();
  }
  const { data: gone, error } = await db.from('entries').delete().eq('id', e.id).select('id');
  if (error) return toast('Could not delete: ' + error.message, 'error');
  if (Array.isArray(gone) && !gone.length) { toast('It was already deleted'); return refreshAll(); }   // the money already went back
  let msg = 'Deleted';
  if (a && link.v) { const nb = await moveBalance(a.id, -link.v); if (nb !== null) msg += '. ' + a.name + ' is back to ' + money(nb, a.currency); }
  dropLocalLink(e.id);
  toast(msg); refreshAll();
}

const BOOK_SQL = `-- FD Finance: safe balances. Run this once in Supabase, SQL Editor, New query.
-- It saves an entry and moves the account balance in ONE step, so one can never happen without the other.
-- It adds functions only. It does not change or delete anything you saved.
alter table public.entries add column if not exists account_id text;
alter table public.entries add column if not exists account_amount numeric;

create or replace function public.fd_version() returns integer
language sql stable set search_path = '' as $$ select 1 $$;

-- add to (or take from) a balance, using the number in the database, never an old one from a phone
create or replace function public.fd_move(p_id text, p_delta numeric) returns jsonb
language plpgsql set search_path = '' as $$
declare r record;
begin
  update public.accounts a set balance = round(coalesce(a.balance, 0) + p_delta, 2), updated_at = now()
    where a.id::text = p_id and a.user_id = auth.uid() returning a.id, a.balance into r;
  if not found then return '[]'::jsonb; end if;
  return jsonb_build_array(jsonb_build_object('id', r.id, 'balance', r.balance));
end $$;

-- p_id empty = new entry, otherwise change that entry
create or replace function public.fd_save_entry(p_id text, p_row jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare cols text; old_acct text; old_amt numeric; new_acct text; new_amt numeric; out_id text; moved jsonb := '[]'::jsonb; step jsonb;
begin
  if auth.uid() is null then raise exception 'You are signed out'; end if;
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
    from pg_catalog.pg_attribute a
    where a.attrelid = 'public.entries'::regclass and a.attnum > 0 and not a.attisdropped
      and p_row ? a.attname and a.attname not in ('id', 'user_id', 'created_at');
  if p_id is null then
    execute format('insert into public.entries (user_id, %1$s) select auth.uid(), %1$s from jsonb_populate_record(null::public.entries, $1) returning id::text, account_id, account_amount', cols)
      into out_id, new_acct, new_amt using p_row;
  else
    select e.account_id, e.account_amount into old_acct, old_amt from public.entries e
      where e.id::text = p_id and e.user_id = auth.uid() for update;
    if not found then raise exception 'This entry was already deleted'; end if;
    execute format('update public.entries set (%1$s) = (select %1$s from jsonb_populate_record(null::public.entries, $1)) where id::text = $2 and user_id = auth.uid() returning id::text, account_id, account_amount', cols)
      into out_id, new_acct, new_amt using p_row, p_id;
  end if;
  if old_acct is not distinct from new_acct then
    if new_acct is not null and coalesce(new_amt, 0) <> coalesce(old_amt, 0) then
      moved := public.fd_move(new_acct, coalesce(new_amt, 0) - coalesce(old_amt, 0));
      if moved = '[]'::jsonb and p_id is null then raise exception 'That account no longer exists'; end if;
    end if;
  else
    if old_acct is not null then moved := public.fd_move(old_acct, -coalesce(old_amt, 0)); end if;
    if new_acct is not null then
      step := public.fd_move(new_acct, coalesce(new_amt, 0));
      if step = '[]'::jsonb then raise exception 'That account no longer exists'; end if;
      moved := moved || step;
    end if;
  end if;
  return jsonb_build_object('id', out_id, 'balances', moved);
end $$;

-- deleting twice gives the money back only once
create or replace function public.fd_delete_entry(p_id text) returns jsonb
language plpgsql set search_path = '' as $$
declare acct text; amt numeric; moved jsonb := '[]'::jsonb;
begin
  delete from public.entries e where e.id::text = p_id and e.user_id = auth.uid() returning e.account_id, e.account_amount into acct, amt;
  if not found then return jsonb_build_object('gone', true, 'balances', moved); end if;
  if acct is not null then moved := public.fd_move(acct, -coalesce(amt, 0)); end if;
  return jsonb_build_object('gone', false, 'balances', moved);
end $$;

-- cash in / out: the transfer, its commission and both balances together
create or replace function public.fd_transfer(p jsonb, p_fee_row jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare fee_id text; moved jsonb := '[]'::jsonb; a jsonb; b jsonb;
begin
  if p_fee_row is not null then
    a := public.fd_save_entry(null, p_fee_row); fee_id := a ->> 'id';
  end if;
  insert into public.transfers (user_id, date, from_account, to_account, amount_out, amount_in, fee, fee_entry, note)
    values (auth.uid(), (p ->> 'date')::date, p ->> 'from_account', p ->> 'to_account', (p ->> 'amount_out')::numeric, (p ->> 'amount_in')::numeric, coalesce((p ->> 'fee')::numeric, 0), fee_id, p ->> 'note');
  a := public.fd_move(p ->> 'from_account', -(p ->> 'amount_out')::numeric);
  b := public.fd_move(p ->> 'to_account', (p ->> 'amount_in')::numeric);
  if a = '[]'::jsonb or b = '[]'::jsonb then raise exception 'One of these accounts no longer exists'; end if;
  return jsonb_build_object('balances', a || b);
end $$;

create or replace function public.fd_undo_transfer(p_id text) returns jsonb
language plpgsql set search_path = '' as $$
declare t record;
begin
  delete from public.transfers x where x.id::text = p_id and x.user_id = auth.uid() returning x.* into t;
  if not found then return jsonb_build_object('gone', true); end if;
  if t.fee_entry is not null then perform public.fd_delete_entry(t.fee_entry); end if;
  perform public.fd_move(t.from_account, t.amount_out);
  perform public.fd_move(t.to_account, -t.amount_in);
  return jsonb_build_object('gone', false);
end $$;

-- only signed in people can call these, and the row rules still apply inside them
revoke execute on function public.fd_version(), public.fd_move(text, numeric), public.fd_save_entry(text, jsonb), public.fd_delete_entry(text), public.fd_transfer(jsonb, jsonb), public.fd_undo_transfer(text) from public, anon;
grant execute on function public.fd_version(), public.fd_move(text, numeric), public.fd_save_entry(text, jsonb), public.fd_delete_entry(text), public.fd_transfer(jsonb, jsonb), public.fd_undo_transfer(text) to authenticated;
notify pgrst, 'reload schema';`;
export function openBookSheet() {
  openSheet('Safe balances', h('div', null,
    h('ol', { class: 'm-steps-howto' }, h('li', null, 'Open your FDFinance project on supabase.com.'), h('li', null, 'Go to SQL Editor and click New query.'), h('li', null, 'Paste the text below and press Run.')),
    h('pre', { class: 'm-sql' }, BOOK_SQL)),
    { footer: h('div', { class: 'foot-row' }, h('button', { class: 'btn btn-ghost', onclick: () => copyText(BOOK_SQL) }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async () => { bookMode = 'idle'; await checkBook(); closeSheet(); renderAll(); toast(bookMode === 'db' ? 'Safe balances are on' : 'Not there yet. Wait a few seconds and try again', bookMode === 'db' ? 'ok' : 'error'); } }, 'I ran it')) });
}
const ACCTS_SQL = `-- FD Finance: link expenses and income to your accounts. Run this once in Supabase, SQL Editor, New query.
alter table public.entries add column if not exists account_id text;
alter table public.entries add column if not exists account_amount numeric;`;
export function openAcctSetupSheet() {
  openSheet('Remember which account', h('div', null,
    h('p', { class: 'hint' }, 'Balances already change when you pick an account. Run this once so FD Finance also remembers which account each entry used. Then deleting an entry puts the money back on any device.'),
    h('ol', { class: 'm-steps-howto' },
      h('li', null, 'Open your project on supabase.com.'),
      h('li', null, 'Go to SQL Editor and click New query.'),
      h('li', null, 'Paste the text below and press Run.')),
    h('pre', { class: 'm-sql' }, ACCTS_SQL),
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'This adds two empty columns to your expenses. Nothing you saved is changed.')),
    { footer: h('div', { class: 'foot-row' },
      h('button', { class: 'btn btn-ghost', onclick: () => copyText(ACCTS_SQL) }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async () => { closeSheet(); await refreshAll(); toast(acctCol() ? 'Linked. FD Finance now remembers the account' : 'Not there yet. Run the SQL, then try again', acctCol() ? 'ok' : 'error'); } }, 'Check again')) });
}
/* change a balance by hand: type the new balance, or add or take an amount */
export function openAdjustSheet(a) {
  const cur = a.currency, sym = SYM[cur] || cur;
  let mode = 'set';
  const inp = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', value: String(num(a.balance)), 'aria-label': 'Amount', autocomplete: 'off' });
  const prev = h('div', { class: 'acct-note' });
  const btn = h('button', { class: 'btn btn-primary' }, 'Save balance');
  const target = () => { const v = parseAmount(inp.value); if (!hasNumber(inp.value)) return null; return mode === 'set' ? v : mode === 'add' ? num(a.balance) + v : num(a.balance) - v; };
  const paint = () => {
    const t = target(); clear(prev);
    if (t === null) prev.textContent = 'Type an amount';
    else prev.append('From ' + money(num(a.balance), cur) + ' to ', h('b', null, money(t, cur)));
    btn.textContent = mode === 'set' ? 'Save balance' : mode === 'add' ? 'Add money' : 'Take money out';
  };
  inp.addEventListener('input', paint);
  const modeSeg = seg([['set', 'New balance'], ['add', '＋ Add'], ['take', '－ Take out']], mode, v => { mode = v; inp.value = v === 'set' ? String(num(a.balance)) : ''; paint(); inp.focus(); }, { full: true });
  btn.addEventListener('click', async () => {
    const t = target(); if (t === null) return shake(inp);
    btn.disabled = true;
    if (mode === 'set') await saveBalance(a.id, Math.round(t * 100) / 100);
    else { const v = parseAmount(inp.value), nb = await moveBalance(a.id, mode === 'add' ? v : -v); if (nb !== null) { toast(a.name + ' is now ' + money(nb, cur)); renderAll(); } }
    closeSheet();
  });
  const linked = cache.entries.filter(e => { const l = entryLink(e); return l && l.a === String(a.id); }).slice(0, 6);
  paint();
  openSheet((ACCOUNT_KINDS[a.kind] || ACCOUNT_KINDS.other)[0] + ' ' + a.name, h('div', null,
    h('div', { class: 'field' }, modeSeg),
    h('div', { class: 'amount-wrap' }, inp, h('span', { class: 'acct-cur' }, sym)),
    prev,
    linked.length ? h('div', { class: 'field', style: { marginTop: '18px' } }, h('span', { class: 'field-label' }, 'Latest entries that moved it'),
      h('div', { class: 'mini-list' }, linked.map(e => { const l = entryLink(e); return h('div', { class: 'mini-row' },
        h('span', { class: 'emo', 'aria-hidden': 'true' }, emojiFor(e)), h('span', { class: 'grow' }, e.description, h('small', null, shortDate(e.date))),
        h('b', { class: l.v >= 0 ? 'pos' : 'neg' }, signed(l.v, cur))); }))) : null),
    { onOpen: () => { inp.focus(); inp.select?.(); }, footer: btn });
}

export async function saveBalance(id, balance) {
  const now = new Date().toISOString();
  const { error } = await db.from('accounts').update({ balance, updated_at: now }).eq('id', id);
  if (error) return toast('Could not save the balance', 'error');
  const a = cache.accounts.find(x => x.id === id);
  if (a) { a.balance = balance; a.updated_at = now; }
  toast('Balance updated');
  renderNetWorth();
}
