/* Daily limit. */
import { SYM } from '../core/config.js';
import { cache, range } from '../core/state.js';
import { $, clear, h, s, shake } from '../core/dom.js';
import { compact, money, parseAmount } from '../core/format.js';
import {
  addMonths, daysBetween, fmtDate, fmtDay, monthBounds, monthLabel, monthShort, shiftDays, startOfWeek, todayStr
} from '../core/dates.js';
import { save } from '../core/storage.js';
import { LIMIT_CURS, conv, dLimit, limitOn, pushSettings, setDLimit, syncNote } from '../core/rates.js';
import { bindTip, hideTip, setTipOwner, showTip, toast } from '../ui/toast.js';
import { closeSheet, finePointer, openSheet } from '../ui/sheet.js';
import { barPath, chart, niceStep, pickable } from '../ui/charts.js';
import { field, fieldSeq, input, section, sectionWith, seg, setFieldSeq, stat } from '../ui/components.js';
import { renderAll } from '../core/data.js';
import { shortDate, zoomTo } from '../analysis/range.js';
import { everydaySpend } from './layers.js';
import { inBase, sumBase } from './runway.js';
import { anQ, catOn, setAnDay, setAnLimit } from '../analysis/filters.js';
import { renderAnalysis } from '../pages/analysis.js';
import { fxId } from '../analysis/visuals.js';
import { anAcct } from '../analysis/accounts.js';

/* ── daily limit: every day, week and month against what you allow yourself ── */
const DAYS_PER_MONTH = 365.25 / 12;
export function limitPerDay(b) { return limitOn() ? conv(Number(dLimit.amount), dLimit.cur, b) : NaN; }
function limitWords(amount, cur) {
  return money(amount, cur) + ' a day. That is ' + money(amount * 7, cur) + ' a week, or about ' + money(amount * DAYS_PER_MONTH, cur, 0) + ' a month.';
}
/* everyday spending per day, whatever the filters or the switch say: rent and big moves never count against the limit */
function dailyTotals(from, to, b) {
  const m = new Map();
  everydaySpend(from, to).forEach(e => { const v = inBase(e, b); if (Number.isFinite(v)) m.set(e.date, (m.get(e.date) || 0) + v); });
  return m;
}
export function limitSection({ r, end, b }) {
  const filtered = catOn() || !!anQ || !!anAcct;
  const edit = h('button', { class: 'btn btn-ghost sm', onclick: openLimitSheet }, limitOn() ? '✏️ Change limit' : 'Set a limit');
  if (!limitOn()) {
    return section('Daily limit', 'Set how much you can spend a day. Then every day, week and month is measured against it.',
      h('div', { class: 'panel limit-empty' },
        h('div', { class: 'limit-empty-emo', 'aria-hidden': 'true' }, '🎯'),
        h('div', null,
          h('div', { class: 'limit-empty-t' }, 'No daily limit yet'),
          h('div', { class: 'hint' }, 'Type a number, or let the app work it out from the money you have and the date it has to last until.')),
        h('button', { class: 'btn btn-primary sm', onclick: openLimitSheet }, 'Set a daily limit')));
  }
  const L = limitPerDay(b);
  const n = daysBetween(r.from, end) + 1;
  if (!Number.isFinite(L) || n <= 0) return null;
  const byD = dailyTotals(r.from, end, b);
  const days = [];
  for (let d = r.from; d <= end; d = shiftDays(d, 1)) days.push({ date: d, value: byD.get(d) || 0 });
  const spent = days.reduce((a, x) => a + x.value, 0), allowed = L * n, gap = allowed - spent;
  const under = days.filter(x => x.value <= L + 0.005).length;
  const soFar = r.current && end < r.to;
  const totalDays = daysBetween(r.from, r.to) + 1, rest = daysBetween(end, r.to);

  /* the sentence that sums it up */
  let say = (gap >= 0 ? (soFar ? 'So far you are ' : 'You stayed ') + money(gap, b) + ' under your limit.' : (soFar ? 'So far you are ' : 'You went ') + money(-gap, b) + ' over your limit.');
  if (soFar && rest > 0 && (range.kind === 'month' || range.kind === 'week')) {
    const perDay = (L * totalDays - spent) / rest;
    say += perDay > 0 ? ' To finish ' + r.label.replace(/^This /, 'this ') + ' on budget, you can spend ' + money(perDay, b) + ' a day for the last ' + rest + (rest === 1 ? ' day.' : ' days.')
      : ' Even spending nothing for the last ' + rest + (rest === 1 ? ' day' : ' days') + ' will not bring it back under.';
  }

  const tone = gap >= 0 ? 'pos' : 'neg';
  const body = h('div', null,
    h('div', { class: 'limit-say ' + (gap >= 0 ? 'good' : 'bad') }, h('i', { 'aria-hidden': 'true' }), say),
    h('div', { class: 'stats four limit-stats' },
      stat('Allowed', money(allowed, b), n + (n === 1 ? ' day' : ' days') + ' × ' + money(L, b)),
      stat('Spent', money(spent, b), 'about ' + money(spent / n, b) + ' a day'),
      stat(gap >= 0 ? 'Under the limit' : 'Over the limit', h('span', { class: tone }, money(Math.abs(gap), b)), Math.round(spent / allowed * 100) + '% of what you allowed'),
      stat('Days under the limit', under + ' of ' + n, Math.round(under / n * 100) + '% of days')),
    n > 1 ? h('div', { class: 'panel' },
      h('div', { class: 'chart-key legend2' },
        h('span', { class: 'lim-ct' }, 'Running balance'),
        h('span', { class: 'sw' }, h('b', { style: { background: 'var(--green)' } }), 'Under the limit'),
        h('span', { class: 'sw' }, h('b', { style: { background: 'var(--red)' } }), 'Over the limit')),
      balanceChart({ days, L, cur: b })) : null);

  /* bars: each day, or each week or month in long periods, with its own allowance */
  const unit = n <= 62 ? 'day' : n <= 400 ? 'week' : 'month';
  const items = [];
  const push = (from, to, label, title, date) => {
    let v = 0, k = 0;
    for (let d = from; d <= to; d = shiftDays(d, 1)) { if (d < r.from || d > end) continue; v += byD.get(d) || 0; k++; }
    if (k) items.push({ label, title, value: v, limit: L * k, days: k, date });
  };
  if (unit === 'day') days.forEach(x => push(x.date, x.date, String(Number(x.date.slice(8))), fmtDay(x.date), x.date));
  else if (unit === 'week') for (let w = startOfWeek(r.from); w <= end; w = shiftDays(w, 7)) push(w, shiftDays(w, 6), shortDate(w), 'Week of ' + fmtDate(w), w);
  else for (let ym = r.from.slice(0, 7); ym <= end.slice(0, 7); ym = addMonths(ym, 1)) { const mb = monthBounds(ym); push(mb.first, mb.last, monthShort(ym), monthLabel(ym), ym + '-15'); }
  const overN = items.filter(x => x.value > x.limit + 0.005).length;
  const pick = unit === 'day' ? i => { setAnDay(items[i].date); setAnLimit(30); renderAnalysis(); $('anList')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    : i => zoomTo(unit, items[i].date);
  if (items.length > 1) body.appendChild(h('div', { class: 'panel' },
    h('div', { class: 'chart-key' }, h('i', { class: 'dash', 'aria-hidden': 'true' }),
      unit === 'day' ? 'Limit ' + money(L, b) + ' a day' : 'Limit for each ' + unit),
    h('div', { class: 'hint limit-hint' }, overN === 0 ? 'Every ' + unit + ' stayed under the limit.' : overN + ' of ' + items.length + ' ' + unit + 's went over. ' + (finePointer() ? 'Click' : 'Tap twice on') + ' a bar to ' + (unit === 'day' ? 'see that day.' : 'open that ' + unit + '.')),
    limitBars({ items, cur: b, line: unit === 'day' ? L : null, label: 'Spending each ' + unit + ' against your limit', onPick: pick })));

  return sectionWith('Daily limit', limitWords(L, b) + (filtered ? ' This counts all your spending, not just your filter.' : ''), edit, body);
}

/* twelve months, as money per day, against the limit */
export function limitMonthsSection({ end, b }) {
  if (!limitOn()) return null;
  const L = limitPerDay(b); if (!Number.isFinite(L)) return null;
  const t = todayStr(), first = cache.entries.filter(e => e.type === 'expense').map(e => e.date).sort()[0];
  if (!first) return null;
  const endYm = end.slice(0, 7), items = [];
  for (let i = 11; i >= 0; i--) {
    const ym = addMonths(endYm, -i); if (ym < first.slice(0, 7)) continue;
    const mb = monthBounds(ym);
    const start = ym === first.slice(0, 7) ? first : mb.first;
    const ahead = cache.entries.reduce((m, e) => e.type === 'expense' && e.date > m && e.date <= mb.last ? e.date : m, t);
    const stop = mb.last <= t ? mb.last : ahead;
    if (stop < start) continue;
    const k = daysBetween(start, stop) + 1, total = sumBase(everydaySpend(start, stop), b);
    items.push({ label: monthShort(ym), title: monthLabel(ym) + (stop < mb.last ? ', so far' : ''), value: total / k, total, limit: L, days: k, allowed: L * k, date: ym + '-15', highlight: i === 0 });
  }
  if (!items.length || !items.some(x => x.total > 0)) return null;
  const good = items.filter(x => x.value <= L + 0.005);
  const best = [...items].sort((x, y) => x.value - y.value)[0];
  const note = good.length + ' of the last ' + items.length + (items.length === 1 ? ' month' : ' months') + ' stayed under ' + money(L, b) + ' a day. ' +
    (items.length > 1 ? 'Best was ' + best.title.replace(', so far', '') + ' at ' + money(best.value, b) + ' a day. ' : '') + (finePointer() ? 'Click' : 'Tap twice on') + ' a month to open it.';
  return section('Months against your limit', note,
    h('div', { class: 'panel' },
      h('div', { class: 'chart-key' }, h('i', { class: 'dash', 'aria-hidden': 'true' }), 'Your limit, ' + money(L, b) + ' a day'),
      limitBars({ items, cur: b, line: L, perDay: true, height: 230, label: 'Money per day each month against your limit', onPick: i => zoomTo('month', items[i].date) })));
}

/* bars that turn red when they pass their limit. With line, one dashed limit line; without, a dash on each bar */
function limitBars({ items, cur, line = null, perDay = false, height = 220, label, onPick = null }) {
  return chart((W, H, box) => {
    const padL = 46, padR = 8, padT = 14, padB = 26;
    const iw = Math.max(10, W - padL - padR), ih = H - padT - padB;
    const max = Math.max(0, ...items.map(d => Math.max(d.value, d.limit)));
    const step = niceStep(max || 1, 3), yMax = Math.max(step, Math.ceil((max || 1) / step) * step);
    const y = v => padT + ih - (v / yMax) * ih;
    const band = iw / Math.max(1, items.length), bw = Math.max(2, Math.min(26, band * 0.62));
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    for (let v = 0; v <= yMax + 1e-9; v += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v), style: { stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', strokeWidth: 1 } }));
      svg.appendChild(s('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end' }, compact(v, cur)));
    }
    const every = Math.max(1, Math.ceil((Math.max(...items.map(d => String(d.label).length)) * 6.6 + 12) / band));
    items.forEach((d, i) => {
      const cx = padL + band * i + band / 2, over = d.value > d.limit + 0.005;
      let bar = null;
      if (d.value > 0) {
        const top = y(d.value);
        bar = s('path', { d: barPath(cx - bw / 2, top, bw, Math.max(1, y(0) - top)), class: 'bar grow-y lim-bar ' + (over ? 'over' : 'under'), style: { animationDelay: Math.min(i * 18, 500) + 'ms' } });
        svg.appendChild(bar);
      }
      if (line === null) svg.appendChild(s('line', { x1: cx - bw / 2 - 3, x2: cx + bw / 2 + 3, y1: y(d.limit), y2: y(d.limit), class: 'lim-tick' }));
      if (i % every === 0) svg.appendChild(s('text', { x: cx, y: H - 7, 'text-anchor': 'middle', class: d.highlight ? 'lbl-strong' : '' }, d.label));
      const hit = s('rect', { x: padL + band * i, y: padT, width: band, height: ih, class: 'hit' });
      bindTip(hit, () => {
        const diff = (perDay ? d.allowed - d.total : d.limit - d.value);
        const rows = perDay
          ? [{ color: over ? 'var(--red)' : 'var(--green)', value: money(d.value, cur), label: 'a day on average' },
             { value: money(d.total, cur), label: 'spent in ' + d.days + (d.days === 1 ? ' day' : ' days') },
             { value: money(d.allowed, cur), label: 'allowed in that time' }]
          : [{ color: over ? 'var(--red)' : 'var(--green)', value: money(d.value, cur), label: 'spent' },
             { value: money(d.limit, cur), label: 'allowed' + (d.days > 1 ? ' for ' + d.days + ' days' : '') }];
        rows.push({ value: (diff >= 0 ? '▼ ' : '▲ ') + money(Math.abs(diff), cur), label: diff >= 0 ? 'under the limit' : 'over the limit' });
        return { title: d.title || d.label, rows };
      }, bar, box);
      if (onPick) pickable(hit, () => { hideTip(); onPick(i); });
      svg.appendChild(hit);
    });
    if (line !== null && line > 0) {
      const ly = y(line);
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: ly, y2: ly, class: 'lim-line' }));
    }
    return svg;
  }, height, label);
}

/* the running balance: allowance so far minus spending so far. Above zero you have money in hand, below you are over */
function balanceChart({ days, L, cur, height = 230 }) {
  const bal = []; let run = 0;
  days.forEach((x, i) => { run += x.value; bal.push(L * (i + 1) - run); });
  return chart((W, H) => {
    const padL = 54, padR = 16, padT = 16, padB = 28, iw = W - padL - padR, ih = H - padT - padB, len = bal.length;
    const lo = Math.min(0, ...bal), hi = Math.max(0, ...bal), span = Math.max(1, hi - lo);
    const step = niceStep(span, 4), yMin = Math.floor(lo / step) * step, yMax = Math.max(yMin + step, Math.ceil(hi / step) * step);
    const x = i => padL + (len <= 1 ? iw / 2 : i / (len - 1) * iw), y = v => padT + ih - (v - yMin) / (yMax - yMin) * ih;
    const up = fxId('lu'), dn = fxId('ld'), cA = fxId('ca'), cB = fxId('cb'), y0 = y(0);
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'flow lim-bal' },
      s('defs', null,
        s('linearGradient', { id: up, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': 'var(--green)', 'stop-opacity': .32 }), s('stop', { offset: '100%', 'stop-color': 'var(--green)', 'stop-opacity': .04 })),
        s('linearGradient', { id: dn, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': 'var(--red)', 'stop-opacity': .04 }), s('stop', { offset: '100%', 'stop-color': 'var(--red)', 'stop-opacity': .32 })),
        s('clipPath', { id: cA }, s('rect', { x: 0, y: 0, width: W, height: Math.max(0, y0) })),
        s('clipPath', { id: cB }, s('rect', { x: 0, y: y0, width: W, height: Math.max(0, H - y0) }))));
    for (let v = yMin; v <= yMax + 1e-9; v += step) {
      const z = Math.abs(v) < 1e-9;
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: z ? 'fl-axis lim-zero' : 'fl-grid' }));
      svg.appendChild(s('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end' }, z ? '0' : (v > 0 ? '+' : '−') + compact(Math.abs(v), cur)));
    }
    /* dates along the bottom */
    if (len <= 62) { const ev = len > 20 ? 7 : len > 10 ? 3 : 1; for (let i = 0; i < len; i += ev) svg.appendChild(s('text', { x: x(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : 'middle' }, i === 0 ? shortDate(days[0].date) : String(Number(days[i].date.slice(8))))); }
    else { let last = -99; days.forEach((dd, i) => { if (dd.date.slice(8) === '01' && x(i) - last > 34) { svg.appendChild(s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, monthShort(dd.date.slice(0, 7)))); last = x(i); } }); }
    const line = bal.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
    const area = line + `L${x(len - 1).toFixed(1)},${y0}L${x(0).toFixed(1)},${y0}Z`;
    svg.appendChild(s('path', { d: area, style: { fill: `url(#${up})` }, 'clip-path': `url(#${cA})`, class: 'fl-area' }));
    svg.appendChild(s('path', { d: area, style: { fill: `url(#${dn})` }, 'clip-path': `url(#${cB})`, class: 'fl-area' }));
    svg.appendChild(s('path', { d: line, class: 'lim-run good', 'clip-path': `url(#${cA})` }));
    svg.appendChild(s('path', { d: line, class: 'lim-run bad', 'clip-path': `url(#${cB})` }));
    const last = bal[len - 1], ex = x(len - 1), ey = y(last);
    svg.append(s('circle', { cx: ex, cy: ey, r: 10, class: 'fl-pulse ' + (last >= 0 ? 'good' : 'bad') }), s('circle', { cx: ex, cy: ey, r: 4.5, class: 'lim-end ' + (last >= 0 ? 'good' : 'bad') }));
    const cross = s('line', { y1: padT, y2: padT + ih, class: 'fl-cross' }), dot = s('circle', { r: 5, class: 'fl-hot' });
    svg.append(cross, dot);
    const hit = s('rect', { x: padL - 10, y: padT, width: iw + 20, height: ih, class: 'hit' });
    const hide = () => { svg.classList.remove('reading'); hideTip(); };
    const show = i => {
      svg.classList.add('reading');
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(bal[i]));
      const rr = svg.getBoundingClientRect(), v = bal[i], dv = days[i].value;
      showTip(rr.left + x(i), rr.top + y(bal[i]), { title: fmtDay(days[i].date), rows: [
        { color: v >= 0 ? 'var(--green)' : 'var(--red)', value: money(Math.abs(v), cur), label: v >= 0 ? 'under your limit by then' : 'over your limit by then' },
        { value: money(dv, cur), label: 'spent that day, ' + (dv <= L + 0.005 ? money(L - dv, cur) + ' under' : money(dv - L, cur) + ' over') }] });
      setTipOwner({ hit, mark: null, chart: null });
    };
    const at = cx => Math.max(0, Math.min(len - 1, Math.round((cx - padL) / (iw || 1) * (len - 1))));
    const move = e => { const rr = svg.getBoundingClientRect(); show(at(e.clientX - rr.left)); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', e => { e.stopPropagation(); move(e); });
    hit.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    svg.appendChild(hit);
    return svg;
  }, height, 'How far under or over your daily limit you are, day by day');
}

/* set or change the limit, with a small calculator: money you have ÷ days it must last */
export function openLimitSheet() {
  const st = { cur: LIMIT_CURS.includes(dLimit.cur) ? dLimit.cur : 'GBP' };
  const amt = input({ type: 'text', inputmode: 'decimal', value: limitOn() ? String(Number(dLimit.amount)) : '', placeholder: '0.00', autocomplete: 'off', enterkeyhint: 'done' });
  const words = h('div', { class: 'hint', style: { marginTop: '-8px', marginBottom: '18px' } });
  const paintWords = () => { const v = parseAmount(amt.value); words.textContent = v > 0 ? limitWords(v, st.cur) : 'Type how much you can spend each day.'; };
  amt.addEventListener('input', paintWords);
  const curSeg = seg(LIMIT_CURS.map(c => [c, SYM[c]]), st.cur, v => { st.cur = v; paintWords(); paintCalc(); });

  /* the calculator */
  const have = input({ type: 'text', inputmode: 'decimal', value: Number(dLimit.planAmt) > 0 ? String(Number(dLimit.planAmt)) : '', placeholder: '0.00', autocomplete: 'off' });
  const until = input({ type: 'date', min: shiftDays(todayStr(), 1), value: dLimit.planEnd && dLimit.planEnd > todayStr() ? dLimit.planEnd : '' });
  const out = h('div', { class: 'calc-out' });
  const useBtn = h('button', { type: 'button', class: 'btn btn-ghost sm', hidden: true });
  let calcVal = 0;
  const paintCalc = () => {
    const m = parseAmount(have.value), d = until.value ? daysBetween(todayStr(), until.value) : 0;   /* from tomorrow: today is usually already spent */
    calcVal = m > 0 && d > 0 ? Math.floor(m / d * 100) / 100 : 0;
    clear(out);
    if (calcVal > 0) {
      out.append(h('b', null, money(calcVal, st.cur) + ' a day'), h('span', null, money(m, st.cur) + ' ÷ ' + d + (d === 1 ? ' day' : ' days') + ', from tomorrow until ' + fmtDate(until.value) + '.'));
      useBtn.hidden = false; useBtn.textContent = 'Use ' + money(calcVal, st.cur) + ' a day';
    } else { out.append(h('span', null, until.value && d <= 0 ? 'Pick a date after today.' : 'Fill in both to see your daily amount.')); useBtn.hidden = true; }
  };
  have.addEventListener('input', paintCalc); until.addEventListener('change', paintCalc); until.addEventListener('input', paintCalc);
  useBtn.addEventListener('click', () => { amt.value = String(calcVal); paintWords(); amt.classList.remove('flash'); void amt.offsetWidth; amt.classList.add('flash'); });
  paintWords(); paintCalc();

  const commit = async amount => {
    setDLimit({ amount, cur: st.cur, planAmt: parseAmount(have.value) > 0 ? parseAmount(have.value) : null, planEnd: until.value || null });
    save('ledger.dailyLimit', dLimit); pushSettings();
    closeSheet(); renderAll();
    toast(amount > 0 ? 'Daily limit set to ' + money(amount, st.cur) : 'Daily limit turned off');
  };
  const saveBtn = h('button', { class: 'btn btn-primary', onclick: () => { const v = parseAmount(amt.value); if (!(v > 0)) return shake(amt); commit(Math.round(v * 100) / 100); } }, 'Save limit');
  const offBtn = limitOn() ? h('button', { class: 'btn btn-ghost', onclick: () => commit(0) }, 'Turn off') : null;
  amt.id = 'f' + (setFieldSeq(fieldSeq + 1));
  openSheet('Daily limit', h('div', null,
    h('div', { class: 'field' }, h('label', { for: amt.id }, 'How much can you spend a day?'), h('div', { class: 'amount-wrap slim' }, amt, curSeg)),
    words,
    h('div', { class: 'calc-box' },
      h('div', { class: 'calc-t' }, '🧮 Work it out'),
      h('div', { class: 'field-row' }, field('Money I have', have), field('It has to last until', until)),
      out, useBtn),
    h('div', { style: { marginTop: '14px' } }, syncNote())),
    { onOpen: () => amt.focus(), footer: h('div', { class: 'foot-row' }, offBtn, saveBtn) });
}
