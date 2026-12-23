/* Cash in and out between your accounts. */
import { SYM, db } from '../core/config.js';
import { cache, user } from '../core/state.js';
import { clear, h, shake } from '../core/dom.js';
import { money, num, parseAmount } from '../core/format.js';
import { fmtDate, todayStr } from '../core/dates.js';
import { load, save } from '../core/storage.js';
import { conv } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { acctCards, delBtn, field, input, section, sectionWith } from '../ui/components.js';
import { refreshAll, renderAll } from '../core/data.js';
import { copyText } from '../pages/trips.js';
import { acctById, acctCol, book, dropLocalLink, moveBalance } from './accounts.js';

/* ══════════════════════════ cash in and out: moving money between your accounts ══════════════════════════
   A transfer is not spending. It takes money out of one account and puts it into another:
     from  −  amount taken out, and the commission
     to    +  amount that arrived (can differ when the currency changes)
   The commission is saved as an expense under Fees, linked to the "from" account,
   so it shows in your spending and deleting it puts the money back. Undo reverses everything. */
const TRANSFERS_SQL = `-- FD Finance: cash in and out between your accounts. Run this once in Supabase, SQL Editor, New query.
create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null default current_date,
  from_account text not null,
  to_account text not null,
  amount_out numeric not null check (amount_out > 0),
  amount_in numeric not null check (amount_in > 0),
  fee numeric not null default 0 check (fee >= 0),
  fee_entry text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists transfers_user_date on public.transfers (user_id, date);
alter table public.transfers enable row level security;
drop policy if exists "transfers are yours" on public.transfers;
create policy "transfers are yours" on public.transfers
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`;
let trStore = 'idle';   // idle, db, missing
const isMissingTransfers = e => ['PGRST205', '42P01', 'PGRST106'].includes(e?.code) || /transfers/i.test(e?.message || '') && /(could not find|does not exist|schema cache)/i.test(e?.message || '');
export async function loadTransfers() {
  const { data, error } = await db.from('transfers').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(200);
  if (error) { trStore = isMissingTransfers(error) ? 'missing' : 'db'; cache.transfers = []; return; }
  trStore = 'db'; cache.transfers = data || [];
}
export function openTransferSheet(preset = {}) {
  if (cache.accounts.length < 2) return toast('Add at least two accounts in Net worth first, like your bank and your cash', 'error');
  if (trStore === 'missing') return openTransferSetupSheet();
  const accts = cache.accounts;
  const cash = accts.find(a => a.kind === 'cash');
  const st = { from: String(preset.from || (accts.find(a => a.kind !== 'cash') || accts[0]).id), to: null, date: todayStr(), autoIn: true };
  st.to = String(preset.to || (cash && String(cash.id) !== st.from ? cash.id : accts.find(a => String(a.id) !== st.from).id));
  const A = id => acctById(id);
  const out = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': 'Amount taken out' });
  const inn = h('input', { class: 'input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': 'Amount that arrived' });
  const fee = h('input', { class: 'input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', 'aria-label': 'Commission' });
  const note = input({ type: 'text', placeholder: 'ATM on campus, exchange office…', maxlength: 120 });
  const date = input({ type: 'date', value: st.date, max: todayStr() });
  const fromBox = h('div'), toBox = h('div');
  const outCur = h('span', { class: 'tr-cur' }), inCur = h('span', { class: 'tr-cur' }), feeCur = h('span', { class: 'tr-cur' });
  const inWrap = h('div', { class: 'field' }), summary = h('div', { class: 'tr-sum' });
  const pills = (box, key, other) => { clear(box); box.appendChild(acctCards(st[key], id => { st[key] = String(id); paint(); }, { off: st[other] })); };
  const same = () => A(st.from)?.currency === A(st.to)?.currency;
  const fillIn = () => {
    if (!st.autoIn) return;
    const o = parseAmount(out.value), f = A(st.from), t = A(st.to);
    if (!(o > 0) || !f || !t) { inn.value = ''; return; }
    const v = same() ? o : conv(o, f.currency, t.currency);
    inn.value = Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '';
  };
  const paintSum = () => {
    clear(summary);
    const f = A(st.from), t = A(st.to), o = parseAmount(out.value), i = same() ? o : parseAmount(inn.value), c = parseAmount(fee.value) || 0;
    if (!f || !t || !(o > 0)) return;
    summary.append(
      h('div', { class: 'tr-line' }, h('span', null, f.name), h('b', { class: 'out' }, '−' + money(o + c, f.currency)), h('small', null, 'now ' + money(num(f.balance), f.currency) + ' → ' + money(num(f.balance) - o - c, f.currency))),
      h('div', { class: 'tr-line' }, h('span', null, t.name), h('b', { class: 'in' }, i > 0 ? '+' + money(i, t.currency) : '…'), h('small', null, i > 0 ? 'now ' + money(num(t.balance), t.currency) + ' → ' + money(num(t.balance) + i, t.currency) : '')),
      c > 0 ? h('div', { class: 'tr-line fee' }, h('span', null, '🏧 Commission, saved as an expense'), h('b', { class: 'out' }, money(c, f.currency))) : null);
  };
  const paint = () => {
    if (st.to === st.from) st.to = String(accts.find(a => String(a.id) !== st.from).id);
    pills(fromBox, 'from', 'to'); pills(toBox, 'to', 'from');
    const f = A(st.from), t = A(st.to);
    outCur.textContent = SYM[f.currency] || f.currency; inCur.textContent = SYM[t.currency] || t.currency; feeCur.textContent = SYM[f.currency] || f.currency;
    clear(inWrap);
    if (!same()) inWrap.append(h('span', { class: 'field-label' }, 'Amount that arrived in ' + t.name), h('div', { class: 'tr-amt' }, inCur, inn),
      h('div', { class: 'hint' }, 'Filled from today\u2019s rate. Change it to what you really got.'));
    fillIn(); paintSum();
  };
  out.addEventListener('input', () => { fillIn(); paintSum(); });
  inn.addEventListener('input', () => { st.autoIn = !inn.value; paintSum(); });
  fee.addEventListener('input', paintSum);
  const go = h('button', { class: 'btn btn-primary' }, 'Move money');
  go.addEventListener('click', async () => {
    const f = A(st.from), t = A(st.to), o = parseAmount(out.value), i = same() ? o : parseAmount(inn.value), c = parseAmount(fee.value) || 0;
    if (!(o > 0)) return shake(out);
    if (!(i > 0)) return shake(inn);
    if (c < 0) return shake(fee);
    go.disabled = true; go.textContent = 'Moving…';
    const d = date.value || todayStr();
    const feeRow = c > 0 ? { date: d, type: 'expense', amount: c, currency: f.currency, description: 'Commission: ' + f.name + ' → ' + t.name, category: 'Fees', subcategory: t.kind === 'cash' ? 'ATM' : f.currency !== t.currency ? 'Exchange' : 'Transfer', account_id: String(f.id), account_amount: -c } : null;
    const safe = await book('fd_transfer', { p: { date: d, from_account: String(f.id), to_account: String(t.id), amount_out: o, amount_in: i, fee: c, note: note.value.trim() || null }, p_fee_row: feeRow });
    if (!safe.missing) {
      if (safe.error) {
        go.disabled = false; go.textContent = 'Move money';
        if (isMissingTransfers(safe.error)) { trStore = 'missing'; closeSheet(); return openTransferSetupSheet(); }
        return toast('Nothing was moved: ' + safe.error.message, 'error');
      }
      closeSheet(); toast('Moved ' + money(o, f.currency) + ' from ' + f.name + ' to ' + t.name + (c ? ', commission ' + money(c, f.currency) : ''));
      return refreshAll();
    }
    /* the commission is an expense, linked to the "from" account */
    let feeId = null;
    if (c > 0) {
      const row = { user_id: user.id, date: d, type: 'expense', amount: c, currency: f.currency, description: 'Commission: ' + f.name + ' → ' + t.name, category: 'Fees', subcategory: t.kind === 'cash' ? 'ATM' : f.currency !== t.currency ? 'Exchange' : 'Transfer' };
      const hasCol = acctCol();
      if (hasCol) { row.account_id = String(f.id); row.account_amount = -c; }
      const { data, error } = await db.from('entries').insert([row]).select('id').single();
      if (error) { go.disabled = false; go.textContent = 'Move money'; return toast('Could not save the commission: ' + error.message, 'error'); }
      feeId = data?.id ?? null;
      if (!hasCol && feeId != null) { const m = load('ledger.entryAcct', {}); m[feeId] = { a: String(f.id), v: -c }; save('ledger.entryAcct', m); }
    }
    const { error } = await db.from('transfers').insert([{ user_id: user.id, date: d, from_account: String(f.id), to_account: String(t.id), amount_out: o, amount_in: i, fee: c, fee_entry: feeId != null ? String(feeId) : null, note: note.value.trim() || null }]);
    if (error) {
      if (feeId != null) await db.from('entries').delete().eq('id', feeId);
      go.disabled = false; go.textContent = 'Move money';
      if (isMissingTransfers(error)) { trStore = 'missing'; closeSheet(); return openTransferSetupSheet(); }
      return toast('Could not save: ' + error.message, 'error');
    }
    await moveBalance(f.id, -(o + c)); await moveBalance(t.id, i);
    closeSheet();
    toast('Moved ' + money(o, f.currency) + ' from ' + f.name + ' to ' + t.name + (c ? ', commission ' + money(c, f.currency) : ''));
    refreshAll();
  });
  openSheet('Cash in / out', h('div', null,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'From'), fromBox),
    h('div', { class: 'tr-arrow', 'aria-hidden': 'true' }, '↓'),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'To'), toBox),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Amount taken out'), h('div', { class: 'tr-amt big' }, outCur, out)),
    inWrap,
    h('div', { class: 'ev-dt' }, h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Commission (optional)'), h('div', { class: 'tr-amt' }, feeCur, fee)), field('Date', date)),
    field('Note', note),
    summary),
    { onOpen: () => out.focus(), footer: h('div', { class: 'foot-row' }, go) });
  paint();
}
async function undoTransfer(tr) {
  const f = acctById(tr.from_account), t = acctById(tr.to_account);
  const feeLive = tr.fee_entry && cache.entries.some(e => String(e.id) === String(tr.fee_entry)) ? num(tr.fee) : 0;
  if (!confirm('Undo this transfer? ' + (f ? money(num(tr.amount_out) + feeLive, f.currency) + ' goes back to ' + f.name : '') + (t ? ' and ' + money(num(tr.amount_in), t.currency) + ' comes off ' + t.name : '') + '.')) return;
  const safe = await book('fd_undo_transfer', { p_id: String(tr.id) });
  if (!safe.missing) {
    if (safe.error) return toast('Could not undo: ' + safe.error.message, 'error');
    if (tr.fee_entry) dropLocalLink(tr.fee_entry);
    toast(safe.data?.gone ? 'It was already undone' : 'Transfer undone'); return refreshAll();
  }
  const { data: gone, error } = await db.from('transfers').delete().eq('id', tr.id).select('id');
  if (error) return toast('Could not undo: ' + error.message, 'error');
  if (Array.isArray(gone) && !gone.length) { toast('It was already undone'); return refreshAll(); }
  if (tr.fee_entry) { await db.from('entries').delete().eq('id', tr.fee_entry); const m = load('ledger.entryAcct', {}); if (m[tr.fee_entry]) { delete m[tr.fee_entry]; save('ledger.entryAcct', m); } }
  /* the commission comes back only if its expense was still there (deleting that expense already gave it back) */
  const feeBack = tr.fee_entry && cache.entries.some(e => String(e.id) === String(tr.fee_entry)) ? num(tr.fee) : 0;
  if (f) await moveBalance(f.id, num(tr.amount_out) + feeBack);
  if (t) await moveBalance(t.id, -num(tr.amount_in));
  toast('Transfer undone'); refreshAll();
}
export function transfersSection() {
  if (trStore === 'missing') return section('Cash in / out', 'Move money between your accounts, like taking cash out of the bank.',
    h('div', { class: 'callout' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, '🏧'), h('div', null, h('div', { class: 'callout-title' }, 'One quick setup first'),
      h('p', null, 'Run one SQL in Supabase so your transfers are saved and can be undone.'),
      h('button', { class: 'btn btn-primary sm', style: { marginTop: '10px' }, onclick: openTransferSetupSheet }, 'Show me how'))));
  const list = (cache.transfers || []).slice(0, 12);
  return sectionWith('Cash in / out', 'Money you moved between accounts. It is not spending; only the commission counts as an expense.',
    h('button', { class: 'btn btn-soft sm', onclick: () => openTransferSheet() }, '⇄ Cash in / out'),
    list.length ? h('div', { class: 'list' }, list.map(tr => {
      const f = acctById(tr.from_account), t = acctById(tr.to_account);
      return h('div', { class: 'row' },
        h('div', { class: 'bubble emo', 'aria-hidden': 'true' }, t?.kind === 'cash' ? '🏧' : '⇄'),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, (f?.name || 'Deleted account') + ' → ' + (t?.name || 'Deleted account')),
          h('div', { class: 'row-sub' }, fmtDate(tr.date) + (num(tr.fee) ? ' · commission ' + money(num(tr.fee), f?.currency || 'GBP') : '') + (tr.note ? ' · ' + tr.note : ''))),
        h('div', null,
          h('div', { class: 'amt' }, money(num(tr.amount_out), f?.currency || 'GBP')),
          f && t && f.currency !== t.currency ? h('div', { class: 'amt-sub' }, '→ ' + money(num(tr.amount_in), t.currency)) : null),
        delBtn(() => undoTransfer(tr), 'Undo this transfer'));
    })) : h('div', { class: 'hint box' }, 'No transfers yet. Took cash out of the bank? Press Cash in / out.'));
}
function openTransferSetupSheet() {
  openSheet('Set up cash in / out', h('div', null,
    h('ol', { class: 'm-steps-howto' }, h('li', null, 'Open your FDFinance project on supabase.com.'), h('li', null, 'Go to SQL Editor and click New query.'), h('li', null, 'Paste the text below and press Run.')),
    h('pre', { class: 'm-sql' }, TRANSFERS_SQL),
    h('div', { class: 'hint box', style: { marginTop: '12px' } }, 'This adds one table for your transfers. Nothing you saved is changed. Only you can see your rows.')),
    { footer: h('div', { class: 'foot-row' },
      h('button', { class: 'btn btn-ghost', onclick: () => copyText(TRANSFERS_SQL) }, 'Copy SQL'),
      h('button', { class: 'btn btn-primary', onclick: async () => { closeSheet(); await loadTransfers(); renderAll(); if (trStore === 'db') { toast('Ready'); openTransferSheet(); } else toast('Not there yet. Run the SQL, then try again', 'error'); } }, 'I ran it')) });
}
