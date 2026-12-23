/* Net worth page. */
import { ACCOUNT_KINDS, SYM, db } from '../core/config.js';
import { cache, rates, user } from '../core/state.js';
import { h, shake } from '../core/dom.js';
import { hasNumber, money, num, parseAmount, signed } from '../core/format.js';
import { dateOf, fmtDate, todayStr } from '../core/dates.js';
import { base, conv, ratesReady } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { countEl, lineChart, stackBar } from '../ui/charts.js';
import { currencyBar, delBtn, empty, field, pageHead, section, sectionWith } from '../ui/components.js';
import { beginView } from '../core/nav.js';
import { dataReady, refreshAll, removeRow } from '../core/data.js';
import { buildHoldings, goldValueTotal, netWorthParts, portfolioUsd, snapTotalIn } from '../core/calc.js';
import {
  acctCol, bookMode, entryLink, openAcctSetupSheet, openAddAccountSheet, openAdjustSheet, openBookSheet, saveBalance
} from '../features/accounts.js';
import { openRatesSheet } from '../features/markets.js';
import { transfersSection } from '../features/transfers.js';

/* ══════════════════════════ NET WORTH ══════════════════════════ */
export function renderNetWorth() {
  const root = beginView('networth');
  root.appendChild(pageHead('networth', { label: 'Add account', onclick: () => openAddAccountSheet() }));
  root.appendChild(currencyBar());
  const b = base(), ready = ratesReady();

  if (!ready) root.appendChild(ratesCallout());

  const p = netWorthParts(b);
  const latest = cache.snapshots[0];
  const lastTotal = latest ? snapTotalIn(latest, b) : null;
  const diff = ready && lastTotal !== null ? p.total - lastTotal : null;
  root.appendChild(h('div', { class: 'hero' },
    h('div', { class: 'hero-label' }, 'Everything you own'),
    h('div', { class: 'hero-nums' }, ready ? countEl(p.total, v => money(v, b)) : h('span', { class: 'hero-num zero' }, '—')),
    h('div', { class: 'hero-sub' },
      diff !== null ? h('span', { class: 'chip ' + (diff >= 0 ? 'good' : 'bad') }, (diff >= 0 ? '▲ ' : '▼ ') + signed(diff, b)) : null,
      diff !== null ? h('span', null, 'since your snapshot on ' + fmtDate(latest.snap_date)) : h('span', null, ready ? 'Save a snapshot below to start tracking change' : 'Set the rates above first'))));

  if (ready) {
    const anyPriced = buildHoldings().open.some(x => x.value !== null);
    const gv = goldValueTotal();
    root.appendChild(section('What it is made of', null, h('div', { class: 'panel' },
      stackBar([
        { label: '📈 Investments', value: p.investments, color: 'var(--c1)' },
        { label: '💍 Gold', value: p.gold, color: 'var(--c4)' },
        { label: '🏦 Cash and bank', value: p.cash, color: 'var(--c3)' },
      ], v => money(v, b), { cols: false }),
      (!anyPriced || gv === null) ? h('div', { class: 'foot-note' },
        !anyPriced ? 'Investments show zero until you refresh prices on the Investments tab. ' : '',
        gv === null ? 'Gold shows zero until you tap ↻ Fetch live on the Gold tab.' : '') : null,
      h('div', { class: 'foot-note' }, 'Investments: ' + money(portfolioUsd(), 'USD') + ' at today’s prices.'))));
  }

  if (bookMode === 'old' && cache.accounts.length) root.appendChild(h('div', { class: 'callout' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, '🛡️'),
    h('div', null, h('div', { class: 'callout-title' }, 'Turn on safe balances'), h('p', null, 'Run one SQL so an expense and its account balance are always saved together.'),
      h('button', { class: 'btn btn-primary sm', style: { marginTop: '10px' }, onclick: openBookSheet }, 'Show me how'))));
  const acctList = h('div', { class: 'list' });
  if (!cache.accounts.length) acctList.appendChild(empty('🏦', 'Add your bank accounts and cash so they count toward your net worth.', { label: 'Add an account', onclick: () => openAddAccountSheet() }));
  cache.accounts.forEach(a => {
    const inp = h('input', { class: 'bal-input', type: 'text', inputmode: 'decimal', value: String(num(a.balance)), 'aria-label': 'Balance of ' + a.name });
    inp.addEventListener('change', () => { if (!hasNumber(inp.value)) { inp.value = String(num(a.balance)); return shake(inp); } saveBalance(a.id, parseAmount(inp.value)); });
    const inBase = conv(a.balance, a.currency, b);
    const [emo] = ACCOUNT_KINDS[a.kind] || ACCOUNT_KINDS.other;
    acctList.appendChild(h('div', { class: 'row' },
      h('button', { class: 'bubble emo acct-open', 'aria-label': 'Change ' + a.name, onclick: () => openAdjustSheet(a) }, emo),
      h('button', { class: 'row-main acct-open', onclick: () => openAdjustSheet(a) },
        h('div', { class: 'row-title' }, a.name),
        h('div', { class: 'row-sub wrap' }, [ready && a.currency !== b && Number.isFinite(inBase) ? 'About ' + money(inBase, b) : null, a.note || null,
          a.updated_at ? dateOf(String(a.updated_at).slice(0, 10)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null].filter(Boolean).join(', '))),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, h('span', { class: 'amt-sub', style: { fontSize: '14px', fontWeight: 800 } }, SYM[a.currency] || a.currency), inp),
      delBtn(() => removeRow('accounts', a.id, 'this account'), 'Delete ' + a.name)));
  });
  const linkedSome = cache.entries.some(e => entryLink(e));
  root.appendChild(sectionWith('Cash and bank', 'Type a new balance in the box, or tap an account to add or take money. Expenses and income you link to an account change it for you.',
    acctCol() === false && cache.accounts.length ? h('button', { class: 'btn btn-ghost sm', onclick: openAcctSetupSheet }, linkedSome ? 'Sync links' : 'Link setup') : null, acctList));
  if (cache.accounts.length >= 2) root.appendChild(transfersSection());

  /* snapshot */
  const dateIn = h('input', { class: 'input', type: 'date', value: todayStr() });
  const noteIn = h('input', { class: 'input', type: 'text', maxlength: 160, placeholder: 'Optional' });
  const snapBtn = h('button', { class: 'btn btn-primary block', disabled: !ready, onclick: () => saveSnapshot(dateIn.value, noteIn.value, snapBtn) }, '📸 Save snapshot');
  root.appendChild(section('Save a snapshot', 'Do this once a month, on the day you buy. It records today’s numbers so you can see the trend.',
    h('div', { class: 'panel' },
      ready ? h('div', { class: 'hint box', style: { marginBottom: '16px' } },
        'This will record ' + money(p.investments, b) + ' in investments, ' + money(p.gold, b) + ' in gold and ' + money(p.cash, b) + ' in cash, ' + money(p.total, b) + ' in total.') : null,
      h('div', { class: 'field-row' }, field('Date', dateIn), field('Note', noteIn)),
      snapBtn,
      h('div', { class: 'foot-note' }, 'Saving twice on one day replaces that day, so you never get duplicates.'))));

  /* history */
  const snaps = [...cache.snapshots].reverse();
  const pts = snaps.map(sn => ({ date: sn.snap_date, value: snapTotalIn(sn, b), note: sn.note || '' })).filter(x => x.value !== null);
  const histBody = [];
  if (pts.length >= 2) histBody.push(h('div', { class: 'panel', style: { marginBottom: '14px' } }, lineChart({ points: pts, cur: b, label: 'Net worth over time' })));
  else if (pts.length === 1) histBody.push(h('div', { class: 'hint box', style: { marginBottom: '14px' } }, 'One snapshot saved. Save another next month and the line appears here.'));
  histBody.push(cache.snapshots.length ? h('div', { class: 'list' }, cache.snapshots.map((sn, i) => {
    const prev = cache.snapshots[i + 1];
    const tot = snapTotalIn(sn, b), pt = prev ? snapTotalIn(prev, b) : null;
    const d = tot !== null && pt !== null ? tot - pt : null;
    return h('div', { class: 'row' },
      h('div', { class: 'bubble emo', 'aria-hidden': 'true' }, '📸'),
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, fmtDate(sn.snap_date)), h('div', { class: 'row-sub' }, sn.note || 'Investments ' + money(sn.investments, sn.base_currency) + ', gold ' + money(sn.gold, sn.base_currency) + ', cash ' + money(sn.cash, sn.base_currency))),
      h('div', null, h('div', { class: 'amt' }, tot !== null ? money(tot, b) : money(sn.total, sn.base_currency)),
        d !== null ? h('div', { class: 'amt-sub', style: { color: d >= 0 ? 'var(--green)' : 'var(--red)' } }, signed(d, b)) : null),
      delBtn(() => removeRow('networth_snapshots', sn.id, 'this snapshot'), 'Delete snapshot'));
  })) : h('div', { class: 'list' }, empty('📸', 'No snapshots yet. Save your first one above.')));
  root.appendChild(section('History', null, histBody));
}
export function ratesCallout() {
  return h('div', { class: 'callout' },
    h('span', { class: 'emo', 'aria-hidden': 'true' }, '💱'),
    h('div', { style: { flex: 1 } },
      h('div', { class: 'callout-title' }, 'Add two exchange rates'),
      h('p', null, 'Your money is in pounds, manat and dollars. With the rates, everything can be added together.'),
      h('button', { class: 'btn btn-primary sm', style: { marginTop: '10px' }, onclick: openRatesSheet }, 'Set rates')));
}

async function saveSnapshot(date, note, btn) {
  if (!user || !ratesReady()) return toast('Set the exchange rates first', 'error');
  if (!dataReady) return toast('Your data is still loading. Try again in a second', 'error');
  const b = base(), p = netWorthParts(b);
  btn.disabled = true;
  const { error } = await db.from('networth_snapshots').upsert({
    user_id: user.id, snap_date: date || todayStr(), base_currency: b,
    investments: Number(p.investments.toFixed(2)), gold: Number(p.gold.toFixed(2)), cash: Number(p.cash.toFixed(2)), total: Number(p.total.toFixed(2)),
    gbp_azn: rates.gbpAzn, usd_azn: rates.usdAzn, note: (note || '').trim() || null,
  }, { onConflict: 'user_id,snap_date' });
  btn.disabled = false;
  if (error) return toast('Could not save: ' + error.message, 'error');
  toast('Snapshot saved'); refreshAll();
}
