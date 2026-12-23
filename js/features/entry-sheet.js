/* The Add sheet for expenses and income. */
import { CAT_EMOJI, EXPENSE_CATS, INCOME_CATS, SUBCATS, SUB_EMOJI, SYM, db } from '../core/config.js';
import { cache, rates, ui, user } from '../core/state.js';
import { append, clear, h, shake } from '../core/dom.js';
import { money, num, parseAmount } from '../core/format.js';
import { dayTitle, daysBetween, todayStr } from '../core/dates.js';
import { load, save } from '../core/storage.js';
import { ratesReady, tryPerUsd } from '../core/rates.js';
import { aurora } from '../ui/mint.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { acctCards, curPicker, field, seg } from '../ui/components.js';
import { dataReady, onReady, refreshAll } from '../core/data.js';
import { EXP_CURS } from '../pages/expenses.js';
import { FIXED_CATS, LAYERS, autoLayer, layerCol } from './layers.js';
import {
  TRIP_CURS, TRIP_SUBS, TRIP_TRANSPORT, activeTrip, nextTrip, openTripSheet, tripById, tripForDate, tripGroup,
  tripOrder, tripState, tripStateText, tripStore
} from '../pages/trips.js';
import {
  acctById, acctCol, acctDelta, balanceNotes, book, bookMode, dropLocalLink, entryLink, linkUp, moveBalance,
  removeEntry
} from './accounts.js';
import { fetchLiveRates } from './markets.js';
import { openTransferSheet } from './transfers.js';

/* ══════════════════════════ SHEETS ══════════════════════════ */
/* preset: { cat, trip, amount, desc, date, cur, sub } fills the sheet in, for example from a trip page */
/* open a saved entry in the same sheet, filled in, to change anything about it */
export function editEntry(e) {
  const link = entryLink(e);
  const plain = [e.subcategory, e.category].filter(Boolean);
  openEntrySheet({ edit: e, type: e.type, amount: String(num(e.amount)), cur: e.currency || 'GBP', cat: e.category || null, sub: e.subcategory || null,
    date: e.date, desc: plain.includes(e.description) ? '' : (e.description || ''), acct: link ? (acctById(link.a) ? link.a : null) : null,
    trip: e.trip_id || null, tripPicked: !!e.trip_id, layer: LAYERS[e.layer] ? e.layer : null });
}
export function openEntrySheet(preset = {}) {
  const live = activeTrip();
  const editing = preset.edit || null;
  /* on Expenses you add to the day on screen. Everywhere else, today */
  const day = ui.view === 'expenses' ? ui.day : todayStr();
  /* on a trip, a new expense starts as a trip expense */
  if (!editing && !preset.cat && live && (day === todayStr() || (day >= live.start_date && day <= live.end_date))) preset = { cat: 'Trip', trip: live.id, ...preset };
  const isTripStart = preset.cat === 'Trip';
  const st = { type: 'expense', cur: isTripStart ? load('ledger.lastTripCur', load('ledger.lastCur', 'GBP')) : load('ledger.lastCur', 'GBP'), cat: null, sub: null, date: day, trip: null, tripPicked: false, ...preset };
  if (preset.trip) st.tripPicked = true;
  if (st.cat === 'Trip' && !preset.date) { const tr = tripById(st.trip); if (tr && !(day >= tr.start_date && day <= tr.end_date) && tripState(tr).k === 'now') st.date = todayStr(); }
  const amount = h('input', { class: 'amount-input', type: 'text', inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Amount', autocomplete: 'off', enterkeyhint: 'done', value: preset.amount || '' });
  const desc = h('input', { class: 'input', type: 'text', maxlength: 200, placeholder: 'Optional', enterkeyhint: 'done', value: preset.desc || '' });
  const dateLabel = h('span', null, dayTitle(st.date));
  const date = h('input', { type: 'date', value: st.date, 'aria-label': 'Date',
    onchange: e => { if (e.target.value) { st.date = e.target.value; dateLabel.textContent = dayTitle(st.date); if (st.cat === 'Trip' && !st.tripPicked) { st.trip = tripForDate(st.date)?.id || st.trip; paintTrip(); } } } });
  const dateChip = h('label', { class: 'date-chip', onclick: () => { try { date.showPicker?.(); } catch { /* not allowed */ } } },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '📅'), dateLabel, date);
  const catGrid = h('div', { class: 'cat-grid', role: 'radiogroup', 'aria-label': 'Category' });
  const subWrap = h('div', { class: 'field', hidden: true }, h('span', { class: 'field-label' }, 'What kind?'));
  const subGrid = h('div', { class: 'pill-grid' }); subWrap.appendChild(subGrid);
  const tripWrap = h('div', { class: 'trip-pick', hidden: true });
  const acctWrap = h('div', { class: 'field acct-pick' });
  /* undefined = you have not said yet. null = you chose None. It never falls back to None by itself */
  const lastAcct = () => { const l = load('ledger.lastAcct', null); return acctById(l) ? l : undefined; };
  st.acct = preset.acct !== undefined ? preset.acct : lastAcct();
  const saveBtn = h('button', { class: 'btn btn-primary' }, editing ? 'Save changes' : 'Save expense');
  /* every expense asks: is this everyday spending? Yes counts it against the daily limit and in the everyday numbers.
     The answer starts on the app's guess, so most of the time you just press Save. */
  st.layer = editing ? preset.layer : null;
  const layerLine = h('div', { class: 'layer-line' });
  const paintLayer = () => {
    clear(layerLine);
    if (!st.cat) { layerLine.hidden = true; return; }
    const a = parseAmount(amount.value);
    const guess = autoLayer({ type: st.type, category: st.cat, amount: a > 0 ? a : 0, currency: st.cur });
    if (st.layer && st.layer === guess) st.layer = null;
    const now = st.layer || guess;
    layerLine.hidden = false;
    layerLine.className = 'layer-line lb-' + now;
    if (st.type === 'income' || layerCol() === false) {
      /* income, or the layer column is not in Supabase yet: just say what the app decided */
      if (now === 'everyday' && st.type === 'income') { layerLine.hidden = true; return; }
      layerLine.appendChild(h('span', { class: 'layer-now' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, LAYERS[now].emo),
        h('span', null, 'Counts as ', h('b', null, LAYERS[now].name.toLowerCase()), now === 'everyday' ? ', so it is in your everyday numbers' : ', so it stays out of your everyday numbers')));
      return;
    }
    const aside = FIXED_CATS.has(st.cat) ? 'fixed' : 'big';
    layerLine.appendChild(h('div', { class: 'layer-q' },
      h('span', { class: 'layer-q-t' }, 'Count it as everyday spending?'),
      seg([['yes', '☕ Yes, everyday'], ['no', (aside === 'fixed' ? '🏠' : '⚡') + ' No, keep aside']], now === 'everyday' ? 'yes' : 'no', v => {
        const pick = v === 'yes' ? 'everyday' : (guess !== 'everyday' ? guess : aside);
        st.layer = pick === guess ? null : pick; paintLayer();
      }, { full: true, cls: 'layer-seg' })));
    layerLine.appendChild(h('div', { class: 'layer-q-h' }, now === 'everyday'
      ? 'Yes means it is normal day to day spending. It counts against your daily limit and in your everyday numbers.'
      : 'No means it is a one off or a fixed bill. It stays out of your daily limit and everyday numbers, but your balances still count it.'));
  };
  const label = () => {
    const a = parseAmount(amount.value);
    const kind = st.type === 'expense' ? (st.cat === 'Trip' ? 'trip expense' : 'expense') : 'income';
    saveBtn.textContent = editing ? 'Save changes' : a > 0 ? 'Save ' + money(a, st.cur) + ' ' + kind : 'Save ' + kind;
    paintLayer();
  };
  /* which account the money leaves or lands in, with a live preview of the new balance */
  const acctNote = h('div', { class: 'acct-note' });
  const paintAcctNote = () => {
    const a = acctById(st.acct), amt = parseAmount(amount.value);
    clear(acctNote);
    if (!a) { acctNote.textContent = st.acct === null ? 'No balance will change.' : 'Pick the account, or None if no balance should change.'; return; }
    if (!(amt > 0)) { acctNote.append('Balance now ', h('b', null, money(num(a.balance), a.currency))); return; }
    const d = acctDelta(st.type, amt, st.cur, a.currency);
    if (d === null) { acctNote.append(h('span', { class: 'neg' }, 'Set your exchange rates first to move ' + SYM[st.cur] + ' into a ' + SYM[a.currency] + ' account.')); return; }
    acctNote.append(st.type === 'income' ? 'Adds ' : 'Takes ', h('b', null, money(Math.abs(d), a.currency)), ', ' + a.name + ' goes from ' + money(num(a.balance), a.currency) + ' to ', h('b', null, money(num(a.balance) + d, a.currency)));
  };
  const paintAcct = () => {
    clear(acctWrap);
    acctWrap.classList.remove('need');
    acctWrap.hidden = dataReady && !cache.accounts.length;
    if (!cache.accounts.length) { if (!dataReady) acctWrap.append(h('div', { class: 'hint' }, 'Loading your accounts…')); return; }
    acctWrap.append(
      h('span', { class: 'field-label' }, st.type === 'income' ? 'Goes into' : 'Paid from'),
      acctCards(st.acct, id => {
        st.acct = id;
        /* match the money to the account when that currency can be typed here */
        const a = acctById(id), list = st.cat === 'Trip' ? TRIP_CURS : EXP_CURS;
        if (a && list.includes(a.currency) && !parseAmount(amount.value)) { st.cur = a.currency; paintCur(); }
        paintAcct();
      }, { none: true }),
      acctNote);
    paintAcctNote();
  };
  amount.addEventListener('input', () => { label(); paintAcctNote(); });
  amount.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); amount.blur(); } });
  desc.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveBtn.click(); } });

  const curBox = h('div', { class: 'cur-box' });
  const paintCur = () => {
    const list = st.cat === 'Trip' ? TRIP_CURS : EXP_CURS;
    if (!list.includes(st.cur)) st.cur = list[0];
    clear(curBox); curBox.appendChild(curPicker(list, st.cur, v => { st.cur = v; label(); paintAcctNote(); }));
    label(); paintAcctNote();
  };
  const pickCat = c => {
    const wasTrip = st.cat === 'Trip';
    st.cat = c; st.sub = null;
    if (c === 'Trip' && !wasTrip) { if (!st.tripPicked) st.trip = tripForDate(st.date)?.id || activeTrip()?.id || nextTrip()?.id || null; st.cur = load('ledger.lastTripCur', st.cur); }
    paintCats(); paintSubs(); paintTrip(); paintCur();
  };
  const paintCats = () => {
    clear(catGrid);
    (st.type === 'expense' ? EXPENSE_CATS : INCOME_CATS).forEach(c => catGrid.appendChild(
      h('button', { type: 'button', class: 'cat' + (st.cat === c ? ' on' : '') + (c === 'Trip' ? ' cat-trip' : ''), role: 'radio', 'aria-checked': st.cat === c, onclick: () => pickCat(c) },
        h('span', { class: 'emo', 'aria-hidden': 'true' }, CAT_EMOJI[c] || '📦'), c)));
  };
  const paintSubs = () => {
    const subs = st.cat === 'Trip' ? null : SUBCATS[st.cat];
    subWrap.hidden = !subs;
    clear(subGrid);
    (subs || []).forEach(sb => subGrid.appendChild(h('button', { type: 'button', class: 'pill' + (st.sub === sb ? ' on' : ''), onclick: () => { st.sub = st.sub === sb ? null : sb; paintSubs(); } },
      h('span', { class: 'emo', 'aria-hidden': 'true' }, SUB_EMOJI[sb] || CAT_EMOJI[sb] || ''), sb)));
  };
  /* trip: which trip, what for, and which transport */
  const paintTrip = () => {
    tripWrap.hidden = st.cat !== 'Trip';
    clear(tripWrap);
    if (st.cat !== 'Trip') return;
    const today = todayStr();
    const choices = [...cache.trips].filter(t => tripState(t).k !== 'past' || daysBetween(t.end_date, today) <= 60 || t.id === st.trip)
      .sort((a, b) => tripOrder(a) - tripOrder(b) || a.start_date.localeCompare(b.start_date));
    const keep = { acct: st.acct, amount: amount.value, desc: desc.value, date: st.date, cur: st.cur, sub: st.sub, cat: 'Trip' };
    const newTrip = h('button', { type: 'button', class: 'pill', onclick: () => openTripSheet(null, { after: id => openEntrySheet({ ...keep, trip: id }) }) }, '＋ New trip');
    let pick;
    if (tripStore === 'db') {
      pick = h('div', { class: 'pill-grid' },
        choices.map(t => h('button', { type: 'button', class: 'pill' + (st.trip === t.id ? ' on' : ''), onclick: () => { st.trip = st.trip === t.id ? null : t.id; st.tripPicked = true; paintTrip(); } },
          h('span', { class: 'emo', 'aria-hidden': 'true' }, t.emoji || '🧳'), t.name, h('small', { class: 'pill-note' }, tripStateText(t)))),
        newTrip);
    } else {
      const t = tripForDate(st.date);
      pick = h('div', null, h('div', { class: 'hint' }, t ? 'Counts for ' + (t.emoji || '🧳') + ' ' + t.name + ', by its date.' : cache.trips.length ? 'No trip around this date, so it is kept as trip spending without a trip.' : 'Add a trip to see its total.'),
        h('div', { class: 'pill-grid', style: { marginTop: '8px' } }, newTrip));
    }
    append(tripWrap, [
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Which trip?'), pick),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'What for?'),
        h('div', { class: 'pill-grid' }, TRIP_SUBS.map(sb => {
          const on = tripGroup(st.sub) === sb && st.sub !== null;
          return h('button', { type: 'button', class: 'pill' + (on ? ' on' : ''), onclick: () => { st.sub = on ? null : sb; paintTrip(); } },
            h('span', { class: 'emo', 'aria-hidden': 'true' }, CAT_EMOJI[sb] || '📦'), sb);
        }))),
      tripGroup(st.sub) === 'Transport' && st.sub ? h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Which transport?'),
        h('div', { class: 'pill-grid' }, TRIP_TRANSPORT.map(sb => h('button', { type: 'button', class: 'pill' + (st.sub === sb ? ' on' : ''), onclick: () => { st.sub = st.sub === sb ? 'Transport' : sb; paintTrip(); } },
          h('span', { class: 'emo', 'aria-hidden': 'true' }, SUB_EMOJI[sb] || CAT_EMOJI[sb] || ''), sb)))) : null]);
  };
  const typeSeg = seg([['expense', 'Expense', 'out'], ['income', 'Income', 'in'], ['transfer', '⇄ Cash in/out']], st.type, v => {
    if (v === 'transfer') { closeSheet(true); setTimeout(() => openTransferSheet(), 60); return; }
    st.type = v; st.cat = null; st.sub = null; paintCats(); paintSubs(); paintTrip(); paintCur(); paintAcct();
  }, { full: true });
  paintCats(); paintSubs(); paintTrip(); paintCur(); paintAcct();
  /* opened before your data arrived: fill in the accounts when it does */
  if (!dataReady) { const f = () => { onReady.delete(f); if (!acctWrap.isConnected) return; if (st.acct === undefined) st.acct = lastAcct(); paintAcct(); label(); }; onReady.add(f); }
  /* false when saving now would miss an account */
  const acctChosen = () => {
    if (!dataReady) { toast('Your accounts are still loading. Try again in a second', 'error'); refreshAll(); return false; }
    if (cache.accounts.length && st.acct === undefined) { acctWrap.classList.add('need'); document.activeElement?.blur?.(); requestAnimationFrame(() => acctWrap.scrollIntoView({ block: 'center' })); toast(st.type === 'income' ? 'Which account did it go into? Pick one, or None' : 'Which account paid? Pick one, or None', 'error'); return false; }
    return true;
  };

  saveBtn.addEventListener('click', async () => {
    if (editing) return saveEdit();
    const a = parseAmount(amount.value);
    if (!(a > 0)) return shake(amount);
    if (!st.cat) { catGrid.animate?.([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], 300); return toast('Pick a category', 'error'); }
    if (!acctChosen()) return;
    const isTrip = st.cat === 'Trip';
    const d = desc.value.trim() || st.sub || st.cat;
    const row = { date: st.date, type: st.type, amount: a, currency: st.cur, description: d, category: st.cat, subcategory: st.sub, user_id: user.id };
    if (isTrip && tripStore === 'db' && st.trip) row.trip_id = st.trip;
    if (st.layer && layerCol() !== false) row.layer = st.layer;
    const acct = acctById(st.acct);
    const delta = acct ? acctDelta(st.type, a, st.cur, acct.currency) : null;
    if (acct && delta === null) return toast('Set your exchange rates first, or pick an account in ' + SYM[st.cur], 'error');
    if (acct && acctCol() !== false) { row.account_id = String(acct.id); row.account_amount = delta; }
    saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
    /* one step in the database: the entry and the balance together, or neither */
    const { user_id: _u, ...bookRow } = row;
    const safe = await book('fd_save_entry', { p_id: null, p_row: acct ? { ...bookRow, account_id: String(acct.id), account_amount: delta } : bookRow });
    const ins = r2 => db.from('entries').insert([r2]).select();
    let made = null, error = safe.error || null;
    if (safe.missing) ({ data: made, error } = await ins(row));
    if (safe.missing && error && /account_(id|amount)/.test(error.message || '')) {
      /* the balance still moves; deleting it later puts the money back once the column exists */
      delete row.account_id; delete row.account_amount; ({ data: made, error } = await ins(row));
    }
    if (safe.missing && error && row.layer && /layer/.test(error.message || '')) {
      /* the layer column is not there yet: save it anyway, and the app sorts it by itself */
      delete row.layer; ({ data: made, error } = await ins(row));
      if (!error) toast('Saved. Run supabase/layers.sql to keep your own "counts as" choice', 'error');
    }
    if (safe.missing && error && row.trip_id && /trip_id/.test(error.message || '')) {
      /* the trips table is there but the expenses column is not: save it anyway, linked by date */
      delete row.trip_id; ({ data: made, error } = await ins(row));
      if (!error) toast('Saved. Run the trips SQL again to link expenses to a trip yourself', 'error');
    }
    saveBtn.disabled = false; label();
    if (error) return toast('Could not save: ' + error.message, 'error');
    let moved = '';
    if (acct && !safe.missing) { const n = balanceNotes(safe.balances); if (n) moved = '. ' + n; save('ledger.lastAcct', acct.id); }
    else if (acct) {
      const newId = Array.isArray(made) && made[0] ? made[0].id : null;
      if (!row.account_id && newId != null) { const m = load('ledger.entryAcct', {}); m[newId] = { a: String(acct.id), v: delta }; save('ledger.entryAcct', m); }
      const nb = await moveBalance(acct.id, delta);
      if (nb !== null) moved = '. ' + acct.name + ' is now ' + money(nb, acct.currency);
      save('ledger.lastAcct', acct.id);
    } else if (cache.accounts.length) moved = '. No account changed';   // None counts for this one only, it is not remembered
    save(isTrip ? 'ledger.lastTripCur' : 'ledger.lastCur', st.cur);
    ui.day = st.date; ui.month = ui.day.slice(0, 7);
    ui.flashKey = ui.day + '|' + d + '|' + a;
    closeSheet();
    const tr = isTrip ? (row.trip_id ? tripById(row.trip_id) : tripForDate(st.date)) : null;
    toast((st.type === 'income' ? 'Income saved' : tr ? 'Saved to ' + tr.name : 'Expense saved') + moved);
    if (((st.cur === 'TRY' && !tryPerUsd()) || (st.cur === 'EUR' && !(rates.eurAzn > 0))) && ratesReady()) fetchLiveRates();   // so lira and euro can be converted
    const when = st.date, kind = st.type;
    refreshAll().then(() => { if (kind === 'expense') aurora.celebrate(when); });
  });

  /* save an edit: change the row, and move money between accounts so balances stay right */
  const saveEdit = async () => {
    const e = editing, a = parseAmount(amount.value);
    if (!(a > 0)) return shake(amount);
    if (!st.cat) return toast('Pick a category', 'error');
    const isTrip = st.cat === 'Trip';
    const d = desc.value.trim() || st.sub || st.cat;
    const row = { date: st.date, type: st.type, amount: a, currency: st.cur, description: d, category: st.cat, subcategory: st.sub };
    if (tripStore === 'db' && 'trip_id' in e) row.trip_id = isTrip ? (st.trip || null) : null;
    if (layerCol()) row.layer = st.layer || null;
    const old = entryLink(e), oldAcct = old ? acctById(old.a) : null, oldV = oldAcct ? num(old.v) : 0;
    const acct = acctById(st.acct);
    const delta = acct ? acctDelta(st.type, a, st.cur, acct.currency) : null;
    if (acct && delta === null) return toast('Set your exchange rates first, or pick an account in ' + SYM[st.cur], 'error');
    const hasCol = acctCol() || bookMode === 'db';
    if (hasCol) { row.account_id = acct ? String(acct.id) : null; row.account_amount = acct ? delta : null; }
    saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
    if (bookMode !== 'old') await linkUp(e);
    const safe = await book('fd_save_entry', { p_id: String(e.id), p_row: { ...row, account_id: acct ? String(acct.id) : null, account_amount: acct ? delta : null } });
    const { error } = safe.missing ? await db.from('entries').update(row).eq('id', e.id) : { error: safe.error };
    saveBtn.disabled = false; saveBtn.textContent = 'Save changes';
    if (error) return toast('Could not save: ' + error.message, 'error');
    /* balances: put the old amount back, take the new one. One step when it is the same account */
    const notes = [];
    if (!safe.missing) { const n = balanceNotes(safe.balances); if (n) notes.push(n); dropLocalLink(e.id); }
    else if (oldAcct && acct && String(oldAcct.id) === String(acct.id)) {
      const diff = Math.round((delta - oldV) * 100) / 100;
      if (diff) { const nb = await moveBalance(acct.id, diff); if (nb !== null) notes.push(acct.name + ' is now ' + money(nb, acct.currency)); }
    } else {
      if (oldAcct && oldV) { const nb = await moveBalance(oldAcct.id, -oldV); if (nb !== null) notes.push(oldAcct.name + ' is back to ' + money(nb, oldAcct.currency)); }
      if (acct) { const nb = await moveBalance(acct.id, delta); if (nb !== null) notes.push(acct.name + ' is now ' + money(nb, acct.currency)); }
    }
    if (safe.missing && !hasCol) { const m = load('ledger.entryAcct', {}); if (acct) m[e.id] = { a: String(acct.id), v: delta }; else delete m[e.id]; save('ledger.entryAcct', m); }
    ui.day = st.date; ui.month = ui.day.slice(0, 7);
    ui.flashKey = st.date + '|' + d + '|' + a;
    closeSheet();
    toast('Changes saved' + (notes.length ? '. ' + notes.join('. ') : ''));
    refreshAll();
  };
  const delEdit = editing ? h('button', { type: 'button', class: 'btn btn-ghost danger', onclick: async () => { closeSheet(); await removeEntry(editing); } }, 'Delete') : null;

  openSheet(editing ? 'Edit entry' : 'Add to your ledger', h('div', null,
    h('div', { class: 'field' }, typeSeg),
    h('div', { class: 'amount-wrap' }, amount, curBox),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Category'), catGrid),
    subWrap, tripWrap, acctWrap,
    field('Note', desc), layerLine),
    { onOpen: () => { if (!editing) amount.focus(); }, footer: h('div', { class: 'foot-row' }, dateChip, delEdit, saveBtn) });
}
