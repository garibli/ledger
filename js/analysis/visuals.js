/* Charts only Analysis uses. */
import { SERIES, WEEKDAYS } from '../core/config.js';
import { h, s } from '../core/dom.js';
import { compact, money, plainPct } from '../core/format.js';
import { shiftDays } from '../core/dates.js';
import { hideTip, setTipOwner, showTip } from '../ui/toast.js';
import { chart, niceStep, pickable } from '../ui/charts.js';
import { fxOn } from '../core/nav.js';
import { shortDate } from './range.js';

/* ══════════════════════════ analysis visuals ══════════════════════════
   A glowing deck with two rings, spark tiles, a flow chart with a scanning crosshair,
   a donut you can hover, and a weekday radar. Every mark answers the pointer. */
let fxSeq = 0;
export const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const fxId = p => p + (++fxSeq);

/* two rings: the outer one is money against the period before, the inner one is how much of the period has gone */
export function ringDeck({ money: mFrac, time: tFrac, big, small, tone = 'accent' }) {
  const C1 = 2 * Math.PI * 52, C2 = 2 * Math.PI * 38;
  const g = fxId('rg');
  const over = mFrac > 1;
  const svg = s('svg', { viewBox: '0 0 128 128', class: 'ring-svg', 'aria-hidden': 'true' },
    s('defs', null,
      s('linearGradient', { id: g, x1: '0', y1: '0', x2: '1', y2: '1' },
        s('stop', { offset: '0%', 'stop-color': 'var(--card-1)' }), s('stop', { offset: '100%', 'stop-color': tone === 'good' ? 'var(--green)' : 'var(--accent)' }))),
    s('circle', { cx: 64, cy: 64, r: 60, class: 'ring-ticks' }),
    s('circle', { cx: 64, cy: 64, r: 52, class: 'ring-track' }),
    s('circle', { cx: 64, cy: 64, r: 38, class: 'ring-track thin' }));
  const arc1 = s('circle', { cx: 64, cy: 64, r: 52, class: 'ring-arc', stroke: `url(#${g})`, 'stroke-dasharray': `0 ${C1}` });
  const arc1b = over ? s('circle', { cx: 64, cy: 64, r: 52, class: 'ring-arc over', 'stroke-dasharray': `0 ${C1}` }) : null;
  const arc2 = s('circle', { cx: 64, cy: 64, r: 38, class: 'ring-arc time', 'stroke-dasharray': `0 ${C2}` });
  svg.append(arc1, ...(arc1b ? [arc1b] : []), arc2);
  const set = () => {
    arc1.setAttribute('stroke-dasharray', `${Math.min(1, mFrac) * C1} ${C1}`);
    if (arc1b) arc1b.setAttribute('stroke-dasharray', `${Math.min(1, mFrac - 1) * C1} ${C1}`);
    arc2.setAttribute('stroke-dasharray', `${Math.max(0, Math.min(1, tFrac)) * C2} ${C2}`);
  };
  if (calmMotion() || !fxOn) set(); else requestAnimationFrame(() => requestAnimationFrame(set));
  return h('div', { class: 'ring' }, svg, h('div', { class: 'ring-center' }, big, h('small', null, small)));
}

/* a small line in a tile; hover to read each point */
export function spark(values, { labels = [], fmt = v => String(v), color = 'var(--accent)', height = 46, kind = 'line' } = {}) {
  return chart((W, H) => {
    const n = values.length, max = Math.max(1e-9, ...values);
    const x = i => n <= 1 ? W / 2 : i / (n - 1) * (W - 4) + 2, y = v => H - 3 - v / max * (H - 8);
    const g = fxId('sp');
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'spark' },
      s('defs', null, s('linearGradient', { id: g, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': .32 }), s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }))));
    if (kind === 'bars') {
      const bw = Math.max(1.5, (W - 4) / n - 2);
      values.forEach((v, i) => svg.appendChild(s('rect', { x: (i / n) * (W - 4) + 2, y: y(v), width: bw, height: Math.max(1, H - 3 - y(v)), rx: 1.5, class: 'spark-bar', style: { fill: color, animationDelay: i * 12 + 'ms' } })));
    } else {
      const d = values.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
      svg.appendChild(s('path', { d: d + `L${x(n - 1)},${H}L${x(0)},${H}Z`, style: { fill: `url(#${g})` } }));
      const line = s('path', { d, class: 'spark-line draw', style: { stroke: color } });
      svg.appendChild(line);
      requestAnimationFrame(() => { try { const L = line.getTotalLength(); line.style.setProperty('--len', L); line.style.strokeDasharray = L; } catch { /* hidden */ } });
    }
    const dot = s('circle', { r: 3.5, class: 'spark-dot', style: { fill: color, opacity: 0 } });
    const guide = s('line', { y1: 0, y2: H, class: 'spark-guide', style: { opacity: 0 } });
    svg.append(guide, dot);
    const hit = s('rect', { x: 0, y: 0, width: W, height: H, class: 'hit' });
    const show = e => {
      const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left) / (W || 1) * (n - 1))));
      const cx = kind === 'bars' ? (i + .5) / n * (W - 4) + 2 : x(i);
      dot.setAttribute('cx', cx); dot.setAttribute('cy', y(values[i])); dot.style.opacity = 1;
      guide.setAttribute('x1', cx); guide.setAttribute('x2', cx); guide.style.opacity = 1;
      showTip(r.left + cx, r.top + y(values[i]), { title: labels[i] || '', rows: [{ value: fmt(values[i]), color }] });
      setTipOwner({ hit, mark: null, chart: null });
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', e => { e.stopPropagation(); show(e); });
    hit.addEventListener('pointerleave', e => { dot.style.opacity = 0; guide.style.opacity = 0; if (e.pointerType === 'mouse') hideTip(); });
    svg.appendChild(hit);
    return svg;
  }, height, 'Trend');
}
export function sparkStat(label, value, note, sp, tone = '') {
  return h('div', { class: 'stat fx-stat' + (tone ? ' ' + tone : '') }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value), note ? h('div', { class: 'stat-note' }, note) : null, sp ? h('div', { class: 'fx-spark' }, sp) : null);
}

/* the running total against the period before, with the gap between them shaded */
export function flowChart({ now, before, from, prevFrom, cur, nowName, beforeName, height = 250 }) {
  return chart((W, H) => {
    const padL = 54, padR = 16, padT = 18, padB = 28, iw = W - padL - padR, ih = H - padT - padB;
    const len = Math.max(now.length, before.length), max = Math.max(1, ...now, ...before);
    const step = niceStep(max, 4), yMax = Math.ceil(max / step) * step;
    const x = i => padL + (len <= 1 ? iw / 2 : i / (len - 1) * iw), y = v => padT + ih - v / yMax * ih;
    const g = fxId('fl'), gUp = fxId('fu'), gDn = fxId('fd');
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'flow' },
      s('defs', null,
        s('linearGradient', { id: g, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': 'var(--accent)', 'stop-opacity': .34 }), s('stop', { offset: '100%', 'stop-color': 'var(--accent)', 'stop-opacity': 0 })),
        s('linearGradient', { id: gUp, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': 'var(--red)', 'stop-opacity': .28 }), s('stop', { offset: '100%', 'stop-color': 'var(--red)', 'stop-opacity': .06 })),
        s('linearGradient', { id: gDn, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: '0%', 'stop-color': 'var(--green)', 'stop-opacity': .06 }), s('stop', { offset: '100%', 'stop-color': 'var(--green)', 'stop-opacity': .26 }))));
    for (let t = 0; t <= yMax + 1e-9; t += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: t === 0 ? 'fl-axis' : 'fl-grid' }));
      svg.appendChild(s('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t, cur)));
    }
    const tickEvery = len > 20 ? 7 : len > 10 ? 3 : 1;
    for (let i = 0; i < len; i += tickEvery) svg.appendChild(s('text', { x: x(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : 'middle' }, String(Number(shiftDays(from, i).slice(8)))));
    const path = arr => arr.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
    /* the gap: red where you are ahead of last time, green where you are behind */
    const m = Math.min(now.length, before.length);
    for (let i = 0; i < m - 1; i++) {
      const a = now[i] - before[i], b2 = now[i + 1] - before[i + 1];
      if (Math.abs(a) + Math.abs(b2) < 1e-6) continue;
      svg.appendChild(s('path', { d: `M${x(i)},${y(now[i])}L${x(i + 1)},${y(now[i + 1])}L${x(i + 1)},${y(before[i + 1])}L${x(i)},${y(before[i])}Z`, class: 'fl-gap', style: { fill: `url(#${(a + b2) > 0 ? gUp : gDn})`, animationDelay: (i / m * 700) + 'ms' } }));
    }
    if (before.length) svg.appendChild(s('path', { d: path(before), class: 'fl-before' }));
    if (now.length) {
      svg.appendChild(s('path', { d: path(now) + `L${x(now.length - 1).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z`, style: { fill: `url(#${g})` }, class: 'fl-area' }));
      const line = s('path', { d: path(now), class: 'fl-now draw' });
      svg.appendChild(line);
      requestAnimationFrame(() => { try { const L = line.getTotalLength(); line.style.setProperty('--len', L); line.style.strokeDasharray = L; } catch { /* hidden */ } });
      const ex = x(now.length - 1), ey = y(now[now.length - 1]);
      svg.append(s('circle', { cx: ex, cy: ey, r: 10, class: 'fl-pulse' }), s('circle', { cx: ex, cy: ey, r: 4.5, class: 'fl-end' }));
    }
    const cross = s('line', { y1: padT, y2: padT + ih, class: 'fl-cross' });
    const d1 = s('circle', { r: 5, class: 'fl-hot' }), d2 = s('circle', { r: 4, class: 'fl-hot ghost' });
    const lab = s('g', { class: 'fl-lab' }, s('rect', { rx: 6, height: 20 }), s('text', { y: 14 }));
    svg.append(cross, d2, d1, lab);
    const hit = s('rect', { x: padL - 10, y: padT, width: iw + 20, height: ih, class: 'hit' });
    const hide = () => { svg.classList.remove('reading'); hideTip(); };
    const show = i => {
      svg.classList.add('reading');
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
      if (i < now.length) { d1.setAttribute('cx', x(i)); d1.setAttribute('cy', y(now[i])); d1.style.display = ''; } else d1.style.display = 'none';
      if (i < before.length) { d2.setAttribute('cx', x(i)); d2.setAttribute('cy', y(before[i])); d2.style.display = ''; } else d2.style.display = 'none';
      const t = lab.querySelector('text'); t.textContent = 'Day ' + (i + 1);
      const tw = t.getComputedTextLength?.() || 40, lx = Math.max(padL, Math.min(W - padR - tw - 14, x(i) - tw / 2 - 7));
      lab.setAttribute('transform', `translate(${lx},${H - padB + 2})`); lab.querySelector('rect').setAttribute('width', tw + 14); t.setAttribute('x', 7);
      const rr = svg.getBoundingClientRect(), rowsT = [];
      const dayVal = (arr, k) => arr[k] - (k ? arr[k - 1] : 0);
      if (i < now.length) rowsT.push({ color: 'var(--accent)', value: money(now[i], cur), label: 'by ' + shortDate(shiftDays(from, i)) + ', ' + money(dayVal(now, i), cur) + ' that day' });
      if (i < before.length) rowsT.push({ color: 'var(--muted)', value: money(before[i], cur), label: 'by ' + shortDate(shiftDays(prevFrom, i)) + ', ' + money(dayVal(before, i), cur) + ' that day' });
      if (i < now.length && i < before.length) { const gp = now[i] - before[i]; rowsT.push({ value: Math.abs(gp) < .005 ? 'Level' : (gp > 0 ? '▲ ' : '▼ ') + money(Math.abs(gp), cur), label: Math.abs(gp) < .005 ? 'with ' + beforeName : (gp > 0 ? 'more than ' : 'less than ') + beforeName }); }
      showTip(rr.left + x(i), rr.top + y(Math.max(now[Math.min(i, now.length - 1)] || 0, before[Math.min(i, before.length - 1)] || 0)), { title: nowName + ', day ' + (i + 1), rows: rowsT });
      setTipOwner({ hit, mark: null, chart: null });
    };
    const at = cx => Math.max(0, Math.min(len - 1, Math.round((cx - padL) / (iw || 1) * (len - 1))));
    const move = e => { const rr = svg.getBoundingClientRect(); show(at(e.clientX - rr.left)); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', e => { e.stopPropagation(); move(e); });
    hit.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    svg.appendChild(hit);
    return svg;
  }, height, 'Running total against the period before');
}

/* donut with a legend; hover either side to light up a slice */
export function donut(rows, cur, { prev = null, upIsGood = false, onPick = null, max = 7, centerLabel = 'Total', palette = SERIES } = {}) {
  if (!rows.length) return h('div', { class: 'empty' }, 'Nothing in this period.');
  let list = rows;
  if (rows.length > max) {
    const rest = rows.slice(max - 1);
    list = rows.slice(0, max - 1).concat([{ key: '__rest', emoji: '➕', label: rest.length + ' more', value: rest.reduce((a, r) => a + r.value, 0), sub: rest.map(r => r.label).join(', ') }]);
  }
  const total = list.reduce((a, r) => a + r.value, 0) || 1;
  const R = 78, C = 2 * Math.PI * R, GAP = list.length > 1 ? 2.2 : 0;
  const svg = s('svg', { viewBox: '0 0 200 200', class: 'donut-svg', 'aria-hidden': 'true' }, s('circle', { cx: 100, cy: 100, r: R, class: 'donut-track' }), s('circle', { cx: 100, cy: 100, r: 94, class: 'donut-orbit' }));
  const cName = h('div', { class: 'dc-name' }, centerLabel), cVal = h('div', { class: 'dc-val' }, money(total, cur)), cPct = h('div', { class: 'dc-pct' }, list.length + (list.length === 1 ? ' part' : ' parts'));
  const center = h('div', { class: 'donut-center' }, cName, cVal, cPct);
  const box = h('div', { class: 'donut' }, h('div', { class: 'donut-fig' }, svg, center));
  const color = (r, i) => r.key === '__rest' ? 'var(--bar-muted)' : palette[i % palette.length];
  let off = 0;
  const slices = [], legendRows = [];
  const focus = i => {
    box.classList.toggle('has-hot', i !== null);
    slices.forEach((sl, k) => sl.classList.toggle('hot', k === i));
    legendRows.forEach((lr, k) => lr.classList.toggle('hot', k === i));
    if (i === null) { cName.textContent = centerLabel; cVal.textContent = money(total, cur); cPct.textContent = list.length + (list.length === 1 ? ' part' : ' parts'); return; }
    const r = list[i];
    cName.textContent = (r.emoji ? r.emoji + ' ' : '') + r.label; cVal.textContent = money(r.value, cur); cPct.textContent = plainPct(r.value / total * 100) + ' of it';
  };
  list.forEach((r, i) => {
    const len = Math.max(0.0001, r.value / total * C - GAP);
    const sl = s('circle', { cx: 100, cy: 100, r: R, class: 'donut-slice', stroke: color(r, i), 'stroke-dasharray': `0 ${C}`, 'stroke-dashoffset': -off, style: { transitionDelay: (i * 70) + 'ms' } });
    const L = len;
    if (calmMotion() || !fxOn) sl.setAttribute('stroke-dasharray', `${L} ${C - L}`);
    else requestAnimationFrame(() => requestAnimationFrame(() => sl.setAttribute('stroke-dasharray', `${L} ${C - L}`)));
    off += r.value / total * C;
    sl.addEventListener('pointerenter', () => focus(i));
    sl.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') focus(null); });
    if (onPick) pickable(sl, () => onPick(r));
    slices.push(sl); svg.appendChild(sl);
  });
  const legend = h('div', { class: 'donut-legend' }, list.map((r, i) => {
    let chip = null;
    if (prev && r.key !== '__rest') {
      const p = prev.get(r.key) || 0;
      if (p <= 0) chip = h('span', { class: 'chip neutral' }, 'new');
      else { const d = (r.value - p) / p * 100; chip = Math.abs(d) < 1 ? h('span', { class: 'chip neutral' }, 'same') : h('span', { class: 'chip ' + ((d > 0) !== upIsGood ? 'bad' : 'good') }, (d > 0 ? '▲ ' : '▼ ') + Math.abs(d).toFixed(0) + '%'); }
    }
    const row = h('div', { class: 'dl-row' + (onPick ? ' pick' : ''), role: onPick ? 'button' : null, tabindex: onPick ? '0' : null, title: r.sub || null },
      h('i', { class: 'dl-sw', style: { background: color(r, i) } }),
      h('span', { class: 'dl-name' }, h('span', { class: 'emo', 'aria-hidden': 'true' }, r.emoji || ''), ' ', r.label),
      chip,
      h('span', { class: 'dl-val' }, money(r.value, cur)),
      h('span', { class: 'dl-pct' }, plainPct(r.value / total * 100)),
      h('span', { class: 'dl-bar' }, h('i', { style: { width: (r.value / list[0].value * 100).toFixed(1) + '%', background: color(r, i), animationDelay: (i * 60) + 'ms' } })));
    row.addEventListener('pointerenter', () => focus(i));
    row.addEventListener('pointerleave', () => focus(null));
    row.addEventListener('focus', () => focus(i)); row.addEventListener('blur', () => focus(null));
    if (onPick) { row.addEventListener('click', () => onPick(r)); row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(r); } }); }
    legendRows.push(row);
    return row;
  }));
  box.appendChild(legend);
  return h('div', { class: 'donut-cq' }, box);
}

/* seven spokes, one per weekday; the shape shows which days cost most */
export function radar(values, cur, { counts = [], prev = null, prevName = '' } = {}) {
  return chart((W, H) => {
    const cx = W / 2, cy = H / 2 + 4, R = Math.min(W, H) / 2 - 30;
    const max = Math.max(1e-9, ...values, ...(prev || []));
    const ang = i => -Math.PI / 2 + i / 7 * Math.PI * 2;
    const pt = (i, v) => [cx + Math.cos(ang(i)) * R * v / max, cy + Math.sin(ang(i)) * R * v / max];
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'radar' });
    [.25, .5, .75, 1].forEach(k => svg.appendChild(s('polygon', { points: [0, 1, 2, 3, 4, 5, 6].map(i => { const a = ang(i); return (cx + Math.cos(a) * R * k).toFixed(1) + ',' + (cy + Math.sin(a) * R * k).toFixed(1); }).join(' '), class: 'rd-ring' })));
    for (let i = 0; i < 7; i++) {
      const [ex, ey] = [cx + Math.cos(ang(i)) * R, cy + Math.sin(ang(i)) * R];
      svg.appendChild(s('line', { x1: cx, y1: cy, x2: ex, y2: ey, class: 'rd-spoke' }));
      const [lx, ly] = [cx + Math.cos(ang(i)) * (R + 16), cy + Math.sin(ang(i)) * (R + 16)];
      svg.appendChild(s('text', { x: lx, y: ly + 4, 'text-anchor': 'middle', class: 'rd-lab' + (values[i] === Math.max(...values) ? ' top' : '') }, WEEKDAYS[i]));
    }
    const poly = arr => arr.map((v, i) => pt(i, v).map(n => n.toFixed(1)).join(',')).join(' ');
    if (prev) svg.appendChild(s('polygon', { points: poly(prev), class: 'rd-prev' }));
    const shape = s('polygon', { points: poly(values), class: 'rd-shape', style: { transformOrigin: `${cx}px ${cy}px` } });
    svg.appendChild(shape);
    const dots = values.map((v, i) => { const [px, py] = pt(i, v); const d = s('circle', { cx: px, cy: py, r: 4, class: 'rd-dot', style: { transformOrigin: `${px}px ${py}px`, animationDelay: (300 + i * 50) + 'ms' } }); svg.appendChild(d); return d; });
    /* one wedge per day to hover */
    for (let i = 0; i < 7; i++) {
      const a0 = ang(i) - Math.PI / 7, a1 = ang(i) + Math.PI / 7, RR = R + 24;
      const wedge = s('path', { d: `M${cx},${cy}L${cx + Math.cos(a0) * RR},${cy + Math.sin(a0) * RR}A${RR},${RR} 0 0 1 ${cx + Math.cos(a1) * RR},${cy + Math.sin(a1) * RR}Z`, class: 'hit' });
      const show = () => {
        svg.classList.add('reading'); dots.forEach((d, k) => d.classList.toggle('hot', k === i));
        const rr = svg.getBoundingClientRect(), [px, py] = pt(i, values[i]);
        const rowsT = [{ color: 'var(--accent)', value: money(values[i], cur), label: 'on an average ' + ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i] }];
        if (prev) rowsT.push({ color: 'var(--muted)', value: money(prev[i], cur), label: prevName });
        if (counts[i]) rowsT.push({ value: String(counts[i]), label: counts[i] === 1 ? 'day like this in the period' : 'days like this in the period' });
        showTip(rr.left + px, rr.top + py, { title: ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][i], rows: rowsT });
        setTipOwner({ hit: wedge, mark: null, chart: null });
      };
      wedge.addEventListener('pointerenter', show);
      wedge.addEventListener('pointerdown', e => { e.stopPropagation(); show(); });
      wedge.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { svg.classList.remove('reading'); dots.forEach(d => d.classList.remove('hot')); hideTip(); } });
      svg.appendChild(wedge);
    }
    return svg;
  }, 270, 'Average spending by weekday');
}

/* sections fade up as you scroll to them, once */
export function anReveal(root) {
  if (calmMotion() || !fxOn || !('IntersectionObserver' in window)) return;
  const els = [...root.querySelectorAll(':scope > .section, :scope > .an-deck, :scope > .stats')];
  const io = new IntersectionObserver(list => list.forEach(en => { if (en.isIntersecting) { en.target.classList.add('rv-in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach((el, i) => { el.classList.add('rv'); el.style.setProperty('--rv-d', Math.min(i, 3) * 70 + 'ms'); io.observe(el); });
}
