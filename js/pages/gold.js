/* Gold page and its form. */
import { CUR_NAME, KARATS, db } from '../core/config.js';
import { cache, goldSpot, setGoldSpot, trGold, ui, user } from '../core/state.js';
import { clear, h, shake } from '../core/dom.js';
import { grams, money, num, parseAmount, parseNum } from '../core/format.js';
import { fmtDate, todayStr } from '../core/dates.js';
import { save } from '../core/storage.js';
import { TR_GOLD_KEYS, TR_NAMES, base, conv, countShown, fmtShown, pushSettings, ratesReady, tryPerUsd } from '../core/rates.js';
import { toast } from '../ui/toast.js';
import { closeSheet, openSheet } from '../ui/sheet.js';
import { currencyBar, delBtn, empty, field, input, pageHead, reportBtn, section, sectionWith, seg, stat } from '../ui/components.js';
import { beginView } from '../core/nav.js';
import { refreshAll, removeRow } from '../core/data.js';
import { fineness, goldValue, pieceValue, pureGrams, shopRate } from '../core/calc.js';
import { renderNetWorth } from './net-worth.js';
import { renderAnalysis } from './analysis.js';
import { fetchGoldPrice } from '../features/markets.js';

/* ══════════════════════════ GOLD ══════════════════════════ */
export function renderGold() {
  const root = beginView('gold');
  root.appendChild(pageHead('gold', { label: 'Add gold', onclick: () => openGoldSheet() }, cache.trades.length || cache.gold.length ? reportBtn('gold') : null));
  root.appendChild(currencyBar());
  const items = cache.gold;
  const gross = items.reduce((a, i) => a + num(i.grams), 0);
  const pure = items.reduce((a, i) => a + pureGrams(i), 0);
  const gv = goldValue();
  const paidBy = {};
  items.forEach(i => { if (num(i.paid) > 0) paidBy[i.currency] = (paidBy[i.currency] || 0) + num(i.paid); });
  const paidEntries = Object.entries(paidBy);
  const canSum = ratesReady() && paidEntries.every(([c]) => ['GBP', 'AZN', 'USD'].includes(c));
  const paidTxt = !paidEntries.length ? fmtShown(0, 'AZN')
    : canSum ? money(paidEntries.reduce((a, [c, v]) => a + conv(v, c, base()), 0), base())
    : paidEntries.map(([c, v]) => money(v, c)).join(' and ');

  root.appendChild(h('div', { class: 'hero' },
    h('div', { class: 'hero-label' }, 'Worth today'),
    h('div', { class: 'hero-nums' }, gv !== null && items.length ? countShown(gv.v, gv.cur) : h('span', { class: 'hero-num zero' }, items.length ? 'Tap ↻ Fetch live' : fmtShown(0, 'AZN'))),
    h('div', { class: 'hero-sub' },
      h('span', { class: 'chip gold' }, grams(pure) + ' pure gold'),
      h('span', null, 'in ' + grams(gross) + ' on the scale')),
    gv && items.length ? h('div', { class: 'hero-sub' }, h('span', { class: 'chip neutral' },
      gv.src === 'table' ? '🏪 What a kuyumcu pays you today, by karat' : '🌍 World price. Tap ↻ Fetch live for shop prices')) : null));

  root.appendChild(h('div', { class: 'stats three' },
    stat('On the scale', grams(gross), items.length + (items.length === 1 ? ' piece' : ' pieces')),
    stat('Pure gold', grams(pure), 'adjusted for purity'),
    stat('You paid', paidTxt, 'gifts count as zero')));

  const fetchBtn = h('button', { class: 'btn btn-primary sm', onclick: () => fetchGoldPrice(goldSpot.cur || 'USD', fetchBtn) }, '↻ Fetch live');
  root.appendChild(turkishMarket(fetchBtn));

  root.appendChild(section('My gold', gv && gv.src === 'table' ? 'Each piece at the price a kuyumcu pays for its karat.' : null, items.length ? h('div', { class: 'list' }, items.map(i => {
    const v = pieceValue(i), rate = shopRate(i);
    return h('div', { class: 'row' },
      h('div', { class: 'bubble gold emo', 'aria-hidden': 'true' }, goldEmoji(i.item_name)),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, i.item_name, h('span', { class: 'badge gold' }, num(i.karat) + 'K'), i.is_gift ? h('span', { class: 'badge' }, 'gift') : null),
        h('div', { class: 'row-sub wrap' }, grams(pureGrams(i)) + ' pure in ' + grams(i.grams) + ', ' + fmtDate(i.buy_date) + (num(i.paid) ? ', paid ' + money(i.paid, i.currency) : ''))),
      h('div', null, h('div', { class: 'amt' }, v === null ? '—' : fmtShown(v.v, v.cur)),
        h('div', { class: 'amt-sub' + (rate ? ' shop' : '') }, rate ? fmtShown(rate, 'TRY') + ' a gram' : 'world price')),
      delBtn(() => removeRow('gold_items', i.id, 'this gold item'), 'Delete ' + i.item_name));
  })) : h('div', { class: 'list' }, empty('💍', 'No gold recorded yet.', { label: 'Add gold', onclick: () => openGoldSheet() }))));

  /* backup: the world price, only used when the Turkish table is missing */
  const priceIn = h('input', { class: 'input', type: 'text', inputmode: 'decimal', id: 'gSpot', value: goldSpot.price ? String(goldSpot.price) : '', placeholder: '0.00' });
  let spotCur = goldSpot.cur || 'AZN';
  const curSeg = seg([['AZN', '₼ AZN'], ['USD', '$ USD'], ['TRY', '₺ TRY'], ['GBP', '£ GBP']], spotCur, v => { spotCur = v; });
  const saveBtn = h('button', { class: 'btn btn-ghost', onclick: () => {
    const p = parseAmount(priceIn.value);
    if (!(p > 0)) return shake(priceIn);
    setGoldSpot({ price: p, cur: spotCur }); save('ledger.goldSpot', goldSpot); pushSettings();
    toast('Backup price saved'); renderGold(); renderNetWorth(); renderAnalysis();
  } }, 'Save price');
  root.appendChild(section('Backup price', 'The world price of one gram of pure 24 karat gold. Only used when the Turkish prices are missing. ↻ Fetch live fills it too.',
    h('div', { class: 'panel' },
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Currency'), h('div', { style: { overflowX: 'auto' } }, curSeg)),
      h('div', { class: 'price-line' }, field('Price per gram', priceIn), saveBtn),
      ui.goldStamp ? h('div', { class: 'hint box', style: { marginTop: '14px' } }, ui.goldStamp) : null)));
}
function turkishMarket(fetchBtn) {
  const note = 'From Bigpara (Kapalıçarşı free market). Shop pays is what a kuyumcu gives you when you sell. Shop sells is what you pay when you buy.';
  if (!trGold?.items?.gram) {
    return sectionWith('🏪 Turkish market', note, fetchBtn, h('div', { class: 'panel' },
      h('div', { class: 'hint' }, 'No Turkish prices yet. Tap ↻ Fetch live to load them.')));
  }
  const at = new Date(trGold.at);
  const hours = (Date.now() - at.getTime()) / 36e5;
  const when = at.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const convertible = ratesReady() && tryPerUsd();
  // one currency: the one you chose; the lira price stays underneath, small, for checking against Bigpara
  const cell = v => h('div', { class: 'trm-num' }, convertible ? fmtShown(v, 'TRY') : money(v, 'TRY', v >= 1000 ? 0 : 2),
    convertible ? h('small', null, money(v, 'TRY', v >= 1000 ? 0 : 2)) : null);
  const ownKarats = new Set(cache.gold.map(i => Number(i.karat)));
  const mine = k => (k === 'has' && ownKarats.has(24)) || (k === 'k22' && ownKarats.has(22)) || (k === 'k18' && ownKarats.has(18)) || (k === 'k14' && ownKarats.has(14));
  const rows = TR_GOLD_KEYS.filter(k => trGold.items[k]).map(k => {
    const q = trGold.items[k], gap = (q.sell / q.buy - 1) * 100;
    return h('div', { class: 'trm-row' + (mine(k) ? ' mine' : '') },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, TR_NAMES[k][0], mine(k) ? h('span', { class: 'badge gold' }, 'you own') : null),
        h('div', { class: 'row-sub' }, TR_NAMES[k][1] + (gap >= 0.5 ? ' · gap ' + gap.toFixed(gap >= 10 ? 0 : 1) + '%' : ''))),
      cell(q.buy), cell(q.sell));
  });
  const fxTxt = tryPerUsd() ? '$1 = ₺' + tryPerUsd().toFixed(2) + ', live market rate' : '';
  return sectionWith('🏪 Turkish market', note, fetchBtn,
    h('div', { class: 'list trm' },
      h('div', { class: 'trm-row trm-head' }, h('div', null, 'Item'), h('div', null, 'Shop pays'), h('div', null, 'Shop sells')),
      rows),
    h('div', { class: 'hint box', style: { marginTop: '12px' } },
      'Fetched ' + when + '. ' + (fxTxt ? fxTxt + '. ' : '') +
      (convertible ? 'Lira turns into ' + CUR_NAME[base()].toLowerCase() + ' through the dollar' + (base() === 'USD' ? '' : ', then your own rates') + '. ' : 'Set your rates (💱) to see these in your currency. ') +
      (hours > 24 ? 'These prices are over a day old, tap ↻ Fetch live for fresh ones. ' : '') +
      'Jewellery has a big gap because the shop does not pay for the craftsmanship.'));
}
function goldEmoji(name) {
  const n = String(name || '').toLowerCase();
  if (/ring|üzük|yüzük/.test(n)) return '💍';
  if (/bracelet|bilezik|chain|zincir|necklace|kolye/.test(n)) return '📿';
  if (/earring|küpe|sırğa/.test(n)) return '💎';
  return '🪙';
}

function openGoldSheet() {
  let karat = 14, gift = false;
  const f = {
    date: input({ type: 'date', value: todayStr() }), name: input({ type: 'text', maxlength: 60, placeholder: 'Ring, çeyrek, bar' }),
    grams: input({ type: 'text', inputmode: 'decimal', placeholder: '0.00' }), ppg: input({ type: 'text', inputmode: 'decimal', placeholder: '0.00' }),
    paid: input({ type: 'text', inputmode: 'decimal', placeholder: '0.00' }), note: input({ type: 'text', maxlength: 200, placeholder: 'Where from, who gave it' }),
  };
  let cur = 'AZN';
  const preview = h('div', { class: 'hint box', hidden: true });
  const upd = () => {
    const g = parseNum(f.grams.value);
    if (!g) { preview.hidden = true; return; }
    preview.hidden = false;
    const pure = g * fineness(karat);
    let txt = karat + 'K is ' + (fineness(karat) * 100).toFixed(1) + '% gold, so ' + grams(g) + ' holds ' + grams(pure) + ' of pure gold.';
    if (goldSpot.price) txt += ' At today’s price that is worth about ' + money(pure * num(goldSpot.price), goldSpot.cur) + '.';
    preview.textContent = txt;
  };
  f.grams.addEventListener('input', upd);
  const karatGrid = h('div', { class: 'pill-grid' });
  const paintK = () => { clear(karatGrid); KARATS.forEach(([k, p]) => karatGrid.appendChild(h('button', { type: 'button', class: 'pill' + (karat === k ? ' on' : ''), onclick: () => { karat = k; paintK(); upd(); } }, k + 'K', h('span', { style: { opacity: .7, fontWeight: 600 } }, p)))); };
  paintK();
  const paidField = field('Paid', f.paid);
  const btn = h('button', { class: 'btn btn-primary block' }, 'Save gold');
  btn.addEventListener('click', async () => {
    const name = f.name.value.trim(), g = parseNum(f.grams.value);
    if (!name) return shake(f.name);
    if (!(g > 0)) return shake(f.grams);
    btn.disabled = true; btn.textContent = 'Saving…';
    const { error } = await db.from('gold_items').insert([{
      buy_date: f.date.value || todayStr(), item_name: name, grams: g, karat, price_per_gram: parseAmount(f.ppg.value),
      paid: gift ? 0 : parseAmount(f.paid.value), currency: cur, is_gift: gift, note: f.note.value.trim() || null, user_id: user.id,
    }]);
    btn.disabled = false; btn.textContent = 'Save gold';
    if (error) return toast('Could not save: ' + error.message, 'error');
    closeSheet(); toast('Gold saved'); refreshAll();
  });
  openSheet('Add gold', h('div', null,
    h('div', { class: 'field' }, seg([['bought', '🛍️ I bought it'], ['gift', '🎁 It was a gift']], 'bought', v => { gift = v === 'gift'; paidField.hidden = gift; }, { full: true })),
    h('div', { class: 'field-row' }, field('What is it', f.name), field('Weight in grams', f.grams)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Purity'), karatGrid),
    preview, h('div', { style: { height: '14px' } }),
    h('div', { class: 'field-row' }, field('Price per gram', f.ppg), paidField),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Currency'), seg([['AZN', '₼'], ['TRY', '₺'], ['USD', '$'], ['GBP', '£']], cur, v => { cur = v; })),
    h('div', { class: 'field-row' }, field('Date', f.date), field('Note', f.note))), { onOpen: () => f.name.focus(), footer: btn });
}
