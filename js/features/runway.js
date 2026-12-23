/* Runway: a budget to a date. */
import { ACCOUNT_KINDS, db, ico } from '../core/config.js';
import { cache } from '../core/state.js';
import { h, shake } from '../core/dom.js';
import { money, num, parseAmount } from '../core/format.js';
import { daysBetween, fmtDate, shiftDays, todayStr } from '../core/dates.js';
import { save } from '../core/storage.js';
import { base, conv, dLimit, pushSettings, ratesReady, runwayCfg, setDLimit } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { curPicker, field, input, seg } from '../ui/components.js';
import { renderAll } from '../core/data.js';
import { EXP_CURS } from '../pages/expenses.js';

/* ══════════════════════════ Runway: a budget to a date ══════════════════════════
   Simple on purpose. It never counts expenses or calendar items by itself.
     money for the plan = the accounts you tick + the amounts you add by hand (money still coming, money still to pay)
     per day            = money for the plan ÷ days left until your end date (today and the end date both count)
   When you start a plan it remembers the money and the date, so it can tell you
   how much you were allowed to spend by today, how much you really spent, and the difference.
   Spent = how much the money for the plan went down since the start. */
const rwAccts = () => { const skip = new Set(runwayCfg.skip.map(String)); return cache.accounts.filter(a => !skip.has(String(a.id))); };
function rwTotal(b) {
  let t = 0;
  rwAccts().forEach(a => { const v = conv(num(a.balance), a.currency, b); if (Number.isFinite(v)) t += v; });
  (runwayCfg.adj || []).forEach(x => { const v = conv(num(x.amt), x.cur || 'GBP', b); if (Number.isFinite(v)) t += v; });
  return t;
}
/* (re)start the plan from today with the money there is now */
function rwRebase() {
  if (!ratesReady()) return;
  runwayCfg.start = todayStr();
  runwayCfg.startAzn = Math.round(rwTotal('AZN') * 100) / 100;
}
function rwSave({ rebase = false } = {}) {
  if (rebase || (runwayCfg.end && runwayCfg.start === todayStr())) rwRebase();   // changes on the first day are still setting up
  runwayCfg.touched = true;
  save('ledger.runway', runwayCfg); pushSettings(); renderAll();
}
export function runwayData(b = base()) {
  if (!ratesReady() || !cache.accounts.length) return null;
  const t = todayStr(), cfg = runwayCfg;
  const accts = rwAccts();
  const fromAccts = accts.reduce((s, a) => { const v = conv(num(a.balance), a.currency, b); return s + (Number.isFinite(v) ? v : 0); }, 0);
  const adj = (cfg.adj || []).map(x => ({ ...x, v: conv(num(x.amt), x.cur || 'GBP', b) })).filter(x => Number.isFinite(x.v));
  const total = fromAccts + adj.reduce((s, x) => s + x.v, 0);
  const R = { b, accts, skipped: cache.accounts.length - accts.length, fromAccts, adj, total, end: cfg.end || null };
  if (!R.end) return R;
  R.done = R.end < t;
  R.daysLeft = R.done ? 0 : daysBetween(t, R.end) + 1;
  R.perDay = R.daysLeft ? Math.floor(total / R.daysLeft * 100) / 100 : 0;   // rounded down, so it never says a penny more than you have
  if (cfg.start && cfg.start <= t && Number.isFinite(cfg.startAzn)) {
    const startTotal = conv(cfg.startAzn, 'AZN', b);
    const days = Math.max(1, daysBetween(cfg.start, R.end) + 1);
    const daily = startTotal / days;
    const gone = Math.min(days, daysBetween(cfg.start, t) + 1);
    const spent = Math.abs(startTotal - total) < 0.005 ? 0 : startTotal - total;
    const dailyR = Math.floor(daily * 100) / 100;
    R.plan = { start: cfg.start, startTotal, days, daily: dailyR, gone, allowed: dailyR * gone, spent };
    R.plan.diff = R.plan.allowed - R.plan.spent;       // + under the plan, − over it
  }
  return R;
}
const rwEndText = R => fmtDate(R.end) + ' · ' + R.daysLeft + (R.daysLeft === 1 ? ' day left' : ' days left');
export function runwayWords(R) {
  if (!R.end) return 'No end date set yet.';
  if (R.done) return 'The plan ended on ' + fmtDate(R.end) + '.';
  let s = 'You can spend ' + money(Math.max(0, R.perDay), R.b) + ' a day until ' + fmtDate(R.end) + ' (' + R.daysLeft + ' days, ' + money(R.total, R.b) + ' left).';
  if (R.plan) s += ' The plan started on ' + fmtDate(R.plan.start) + ' at ' + money(R.plan.daily, R.b) + ' a day. So far you are ' + money(Math.abs(R.plan.diff), R.b) + (R.plan.diff >= 0 ? ' under' : ' over') + ' the plan.';
  return s;
}
/* the card on Home */
export function runwayCard(where = 'home') {
  const R = runwayData();
  if (!R) return null;
  if (!R.end) return h('button', { type: 'button', class: 'runway-card good ' + where, onclick: openRunwaySheet },
    h('div', { class: 'rw-top' }, h('span', { class: 'rw-label' }, ico('runway'), 'Runway')),
    h('div', { class: 'rw-big sm' }, 'How much can I spend a day?'),
    h('div', { class: 'rw-sub' }, 'Pick your accounts and an end date, like the day you fly home. Tap to set it up.'));
  if (R.done) return h('button', { type: 'button', class: 'runway-card good ' + where, onclick: openRunwaySheet },
    h('div', { class: 'rw-top' }, h('span', { class: 'rw-label' }, ico('runway'), 'Runway')),
    h('div', { class: 'rw-big sm' }, 'Your plan ended on ' + fmtDate(R.end)),
    h('div', { class: 'rw-sub' }, 'Tap to set a new end date.'));
  const P = R.plan, per = Math.max(0, R.perDay);
  const tone = R.total <= 0 ? 'bad' : P && P.diff < -P.daily * 3 ? 'bad' : P && P.diff < 0 ? 'warn' : 'good';
  const moneyLeft = P && P.startTotal > 0 ? Math.max(0, Math.min(100, R.total / P.startTotal * 100)) : 100;
  const timeLeft = P ? Math.max(0, Math.min(100, R.daysLeft / P.days * 100)) : 100;
  return h('button', { type: 'button', class: 'runway-card ' + tone + ' ' + where, onclick: openRunwaySheet, 'aria-label': 'Runway: ' + runwayWords(R) + ' Tap for details.' },
    h('div', { class: 'rw-top' }, h('span', { class: 'rw-label' }, ico('runway'), 'Runway'), h('span', { class: 'rw-pace' }, money(R.total, R.b) + ' left')),
    h('div', { class: 'rw-big' }, money(per, R.b), h('small', null, ' a day')),
    h('div', { class: 'rw-sub' }, 'until ' + rwEndText(R)),
    P ? h('div', { class: 'rw-chips' },
      h('span', { class: 'rw-chip ' + (P.diff >= 0 ? 'good' : 'bad') }, (P.diff >= 0 ? '▼ ' : '▲ ') + money(Math.abs(P.diff), R.b) + (P.diff >= 0 ? ' under plan' : ' over plan')),
      h('span', { class: 'rw-chip' }, 'Plan ' + money(P.daily, R.b) + ' a day')) : null,
    P ? h('div', { class: 'rw-bar two', 'aria-hidden': 'true', title: 'Money left compared with time left' },
      h('i', { style: { width: moneyLeft + '%' } }), h('b', { class: 'time', style: { left: timeLeft + '%' } })) : null,
    P ? h('div', { class: 'rw-foot' }, h('span', null, Math.round(moneyLeft) + '% of the money left'), h('span', null, Math.round(timeLeft) + '% of the time left')) : null);
}
function openRunwaySheet() {
  const R = runwayData(); if (!R) return;
  const b = R.b, skip = new Set(runwayCfg.skip.map(String));
  const reopen = () => { closeSheet(true); setTimeout(openRunwaySheet, 60); };
  const line = (label, v, cls = '', extra = null) => h('div', { class: 'rw-line ' + cls }, h('span', null, label), h('b', null, v), extra);
  /* the end date */
  const end = input({ type: 'date', min: shiftDays(todayStr(), 1), value: runwayCfg.end || '' });
  end.addEventListener('change', () => { if (!end.value) return; runwayCfg.end = end.value; rwSave({ rebase: true }); reopen(); });
  /* amounts by hand */
  const adjName = input({ type: 'text', placeholder: 'Scholarship, dorm fee…', maxlength: 40 });
  const adjAmt = h('input', { class: 'input', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off' });
  const st = { cur: 'GBP', flow: 'in' };
  const adjAdd = () => {
    const a = parseAmount(adjAmt.value), n = adjName.value.trim().replace(/\|/g, '/');
    if (!n) return shake(adjName);
    if (!(a > 0)) return shake(adjAmt);
    const item = { name: n, cur: st.cur, amt: st.flow === 'in' ? a : -a };
    /* same name the other way round: remove the old one from the database too, or it would come back */
    db.from('prices').delete().eq('ticker', rwAdjTicker({ ...item, amt: -item.amt })).then(() => {});
    runwayCfg.adj = [...(runwayCfg.adj || []).filter(x => !(x.name === n && x.cur === st.cur)), item];
    rwSave(); reopen();
  };
  const adjRemove = x => {
    runwayCfg.adj = (runwayCfg.adj || []).filter(y => !(y.name === x.name && y.cur === x.cur));
    db.from('prices').delete().eq('ticker', rwAdjTicker(x)).then(() => {});
    rwSave(); reopen();
  };
  const accts = h('div', { class: 'rw-accts' }, cache.accounts.map(a => {
    const on = !skip.has(String(a.id));
    return h('label', { class: 'rw-acct' + (on ? ' on' : '') },
      h('input', { type: 'checkbox', checked: on || null, onchange: ev => {
        const set = new Set(runwayCfg.skip.map(String));
        if (ev.target.checked) set.delete(String(a.id)); else set.add(String(a.id));
        runwayCfg.skip = [...set]; rwSave({ rebase: !!runwayCfg.end }); reopen();
      } }),
      h('span', { class: 'emo', 'aria-hidden': 'true' }, (ACCOUNT_KINDS[a.kind] || ACCOUNT_KINDS.other)[0]), h('span', null, a.name), h('small', null, money(num(a.balance), a.currency)));
  }));
  const P = R.plan, per = R.end && !R.done ? Math.max(0, R.perDay) : null;
  const sum = h('div', { class: 'rw-sum' },
    line('Accounts you ticked', money(R.fromAccts, b)),
    ...R.adj.map(x => line((x.v >= 0 ? '+ ' : '− ') + x.name, money(Math.abs(x.v), b), x.v >= 0 ? 'in' : 'out',
      h('button', { type: 'button', class: 'rw-x', 'aria-label': 'Remove ' + x.name, title: 'Remove (when it has arrived or been paid)', onclick: () => adjRemove(x) }, '✕'))),
    line('= Money for the plan', money(R.total, b), 'tot'),
    R.end && !R.done ? line('÷ Days left (to ' + fmtDate(R.end) + ')', String(R.daysLeft)) : null,
    per !== null ? line('= You can spend', money(per, b) + ' a day', 'tot big') : null);
  const planBox = P && !R.done ? h('div', { class: 'rw-plan' },
    h('div', { class: 'rw-plan-row' },
      h('div', null, h('small', null, 'Plan per day'), h('b', null, money(P.daily, b))),
      h('div', null, h('small', null, 'Budget so far'), h('b', null, money(P.allowed, b)), h('em', null, P.gone + ' of ' + P.days + ' days')),
      h('div', null, h('small', null, 'Spent so far'), h('b', null, money(P.spent, b))),
      h('div', { class: P.diff >= 0 ? 'good' : 'bad' }, h('small', null, P.diff >= 0 ? 'Under plan' : 'Over plan'), h('b', null, money(Math.abs(P.diff), b)))),
    h('div', { class: 'hint' }, P.gone === 1 && P.spent === 0 ? 'Your plan starts today with ' + money(P.startTotal, b) + '. Spend less than ' + money(P.daily, b) + ' a day and the under plan number grows.' : 'Started ' + fmtDate(P.start) + ' with ' + money(P.startTotal, b) + '. ' + (P.diff >= 0
      ? 'You are ahead, so from now on you can spend ' + money(per, b) + ' a day instead of ' + money(P.daily, b) + '.'
      : 'You spent more than planned, so the rest has to stretch: ' + money(per, b) + ' a day instead of ' + money(P.daily, b) + '.')),
    h('button', { type: 'button', class: 'btn btn-ghost sm', onclick: () => { if (confirm('Start the plan again from today with ' + money(R.total, b) + '?')) { rwSave({ rebase: true }); reopen(); } } }, '↺ Start over from today')) : null;
  const flowSeg = seg([['in', '+ Still coming'], ['out', '− Still to pay']], st.flow, v => { st.flow = v; }, { full: true });
  const curSeg = curPicker(EXP_CURS, st.cur, v => { st.cur = v; });
  openSheet('Runway', h('div', null,
    per !== null ? h('div', { class: 'rw-hero' }, h('div', { class: 'rw-big' }, money(per, b), h('small', null, ' a day')), h('div', { class: 'hint' }, 'You can spend this every day until ' + fmtDate(R.end) + '.')) : null,
    field('Spend the money until', end),
    sum,
    planBox,
    per !== null ? h('button', { type: 'button', class: 'btn btn-soft sm', style: { marginTop: '12px' }, onclick: () => {
      setDLimit({ ...dLimit, amount: per, cur: b, planAmt: Math.round(R.total * 100) / 100, planEnd: R.end });
      save('ledger.dailyLimit', dLimit); pushSettings(); renderAll(); toast('Daily limit set to ' + money(per, b));
    } }, 'Use ' + money(per, b) + ' as my daily limit') : null,
    h('div', { class: 'field', style: { marginTop: '20px' } }, h('span', { class: 'field-label' }, 'Add money by hand'),
      h('div', { class: 'hint', style: { marginBottom: '8px' } }, 'Money that is not in your accounts yet, or money you still have to pay. Remove it with ✕ once it has arrived or been paid.'),
      flowSeg,
      h('div', { class: 'rw-adj-row' }, adjName, adjAmt, h('button', { type: 'button', class: 'btn btn-primary sm', onclick: adjAdd }, 'Add')),
      curSeg),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Accounts that count'), accts),
    h('div', { class: 'hint box' }, 'Runway only uses the numbers here. It never takes expenses or calendar items off by itself. Spending shows up when your account balances go down.')),
    { onOpen: () => { if (!runwayCfg.end) end.focus(); } });
}
export const rwAdjTicker = x => (num(x.amt) < 0 ? '@RWO|' : '@RWA|') + (x.cur || 'GBP') + '|' + encodeURIComponent(x.name).slice(0, 120);
export function inBase(e, b) { return conv(e.amount, e.currency || 'GBP', b); }
export function sumBase(rows, b) { return rows.reduce((a, e) => { const v = inBase(e, b); return a + (Number.isFinite(v) ? v : 0); }, 0); }
