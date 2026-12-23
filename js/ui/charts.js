/* Charts used on more than one page. */
import { SYM, WEEKDAYS } from '../core/config.js';
import { clear, h, s } from '../core/dom.js';
import { compact, money, plainPct, signed } from '../core/format.js';
import { dateOf, fmtDate, fmtDay, shiftDays, startOfWeek } from '../core/dates.js';
import { bindTip, hideTip, setTipOwner, showTip } from './toast.js';

/* ══════════════════════════ charts ══════════════════════════ */
export function chart(draw, height, label) {
  const box = h('div', { class: 'chart', style: { height: height + 'px' }, role: 'img', 'aria-label': label || 'Chart' });
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    if (!box.isConnected) { ro.disconnect(); return; }
    const w = Math.floor(box.clientWidth);
    if (!w || w === lastW) return;
    lastW = w;
    clear(box);
    box.appendChild(draw(w, height, box));
  });
  ro.observe(box);
  box._ro = ro;
  return box;
}
export function niceStep(max, ticks = 3) {
  if (!(max > 0)) return 1;
  const raw = max / ticks, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
export function barPath(x, y, w, ht, r = 4) {
  r = Math.min(r, w / 2, ht);
  return `M${x},${y + ht}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + ht}Z`;
}

/* columns: items [{label, value, title, highlight}] */
export function columnChart({ items, cur, height = 210, avg = null, avgLabel = 'average', emphasis = false, labelHighlight = false, label, onPick = null }) {
  return chart((W, H, box) => {
    const padL = 46, padR = 8, padT = labelHighlight ? 22 : 12, padB = 26;
    const iw = Math.max(10, W - padL - padR), ih = H - padT - padB;
    const max = Math.max(0, ...items.map(d => d.value), avg || 0);
    const step = niceStep(max || 1, 3);
    const yMax = Math.max(step, Math.ceil((max || 1) / step) * step);
    const y = v => padT + ih - (v / yMax) * ih;
    const band = iw / Math.max(1, items.length);
    const bw = Math.max(2, Math.min(24, band * 0.62));
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    for (let t = 0; t <= yMax + 1e-9; t += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), style: { stroke: t === 0 ? 'var(--axis)' : 'var(--grid)', strokeWidth: 1 } }));
      svg.appendChild(s('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t, cur)));
    }
    const every = Math.max(1, Math.ceil(34 / band));
    items.forEach((d, i) => {
      const cx = padL + band * i + band / 2;
      let bar = null;
      if (d.value > 0) {
        const top = y(d.value), hgt = y(0) - top;
        const fill = emphasis || items.some(x => x.highlight) ? (d.highlight ? 'var(--accent)' : 'var(--bar-muted)') : 'var(--accent)';
        bar = s('path', { d: barPath(cx - bw / 2, top, bw, Math.max(1, hgt)), class: 'bar grow-y', style: { fill, animationDelay: Math.min(i * 18, 500) + 'ms' } });
        svg.appendChild(bar);
        if (labelHighlight && d.highlight) svg.appendChild(s('text', { x: cx, y: top - 7, 'text-anchor': 'middle', class: 'lbl-strong fade-in' }, compact(d.value, cur)));
      }
      if (i % every === 0) svg.appendChild(s('text', { x: cx, y: H - 7, 'text-anchor': 'middle' }, d.label));
      const hit = s('rect', { x: padL + band * i, y: padT, width: band, height: ih, class: 'hit' });
      bindTip(hit, () => ({ title: d.title || d.label, rows: [{ value: money(d.value, cur), label: d.note || '' }] }), bar, box);
      if (onPick) pickable(hit, () => { hideTip(); onPick(i); });
      svg.appendChild(hit);
    });
    if (avg !== null && avg > 0) {
      const ay = y(avg);
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: ay, y2: ay, style: { stroke: 'var(--ink-2)', strokeWidth: 1.5, pointerEvents: 'none' } }));
    }
    return svg;
  }, height, label);
}

/* two bars per slot, e.g. income and spending: items [{label, title, a, b}] */
export function pairedChart({ items, cur, height = 220, aName, bName, aColor, bColor, label }) {
  return chart((W, H, box) => {
    const padL = 46, padR = 8, padT = 12, padB = 26;
    const iw = Math.max(10, W - padL - padR), ih = H - padT - padB;
    const max = Math.max(0, ...items.flatMap(d => [d.a, d.b]));
    const step = niceStep(max || 1, 3);
    const yMax = Math.max(step, Math.ceil((max || 1) / step) * step);
    const y = v => padT + ih - (v / yMax) * ih;
    const band = iw / Math.max(1, items.length);
    const bw = Math.max(3, Math.min(18, band * 0.32));
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    for (let t = 0; t <= yMax + 1e-9; t += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), style: { stroke: t === 0 ? 'var(--axis)' : 'var(--grid)', strokeWidth: 1 } }));
      svg.appendChild(s('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t, cur)));
    }
    items.forEach((d, i) => {
      const cx = padL + band * i + band / 2;
      const bars = [];
      [[d.a, aColor, -1], [d.b, bColor, 1]].forEach(([v, color, side], j) => {
        if (!(v > 0)) return;
        const top = y(v), x = side < 0 ? cx - bw - 1 : cx + 1;
        const el = s('path', { d: barPath(x, top, bw, Math.max(1, y(0) - top)), class: 'bar grow-y', style: { fill: color, animationDelay: Math.min(i * 40 + j * 20, 500) + 'ms' } });
        svg.appendChild(el); bars.push(el);
      });
      svg.appendChild(s('text', { x: cx, y: H - 7, 'text-anchor': 'middle' }, d.label));
      const hit = s('rect', { x: padL + band * i, y: padT, width: band, height: ih, class: 'hit' });
      const left = d.a - d.b;
      bindTip(hit, () => ({ title: d.title || d.label, rows: [
        { value: money(d.a, cur), label: aName, color: aColor },
        { value: money(d.b, cur), label: bName, color: bColor },
        { value: signed(left, cur), label: left >= 0 ? 'left over' : 'more out than in' }] }), bars[0] || null, box);
      svg.appendChild(hit);
    });
    return svg;
  }, height, label);
}

/* line: points [{date, value, title}] */
export function lineChart({ points, cur, height = 200, label }) {
  return chart((W, H, box) => {
    const padL = 52, padR = 14, padT = 14, padB = 26;
    const iw = W - padL - padR, ih = H - padT - padB;
    const vals = points.map(p => p.value);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi === lo) { hi += Math.abs(hi) * 0.05 || 1; lo -= Math.abs(lo) * 0.05 || 1; }
    const pad = (hi - lo) * 0.15;
    const step = niceStep(hi - lo + 2 * pad, 3);
    const yMin = Math.floor((lo - pad) / step) * step, yMax = Math.ceil((hi + pad) / step) * step;
    const t0 = dateOf(points[0].date).getTime(), t1 = dateOf(points[points.length - 1].date).getTime();
    const x = d => padL + (t1 === t0 ? iw / 2 : ((dateOf(d).getTime() - t0) / (t1 - t0)) * iw);
    const y = v => padT + ih - ((v - yMin) / (yMax - yMin)) * ih;
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    for (let t = yMin; t <= yMax + 1e-9; t += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), style: { stroke: 'var(--grid)', strokeWidth: 1 } }));
      svg.appendChild(s('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t, cur)));
    }
    svg.appendChild(s('text', { x: padL, y: H - 7, 'text-anchor': 'start' }, fmtDate(points[0].date)));
    svg.appendChild(s('text', { x: W - padR, y: H - 7, 'text-anchor': 'end' }, fmtDate(points[points.length - 1].date)));
    const xy = points.map(p => [x(p.date), y(p.value)]);
    let len = 0; for (let i = 1; i < xy.length; i++) len += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
    svg.appendChild(s('path', {
      d: xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(''), class: 'draw',
      style: { fill: 'none', stroke: 'var(--accent)', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round', strokeDasharray: len, '--len': len },
    }));
    xy.forEach(([px, py], i) => svg.appendChild(s('circle', { cx: px, cy: py, r: i === xy.length - 1 ? 5 : 4, class: 'pop', style: { fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 } })));
    const cross = s('line', { y1: padT, y2: padT + ih, style: { stroke: 'var(--ink-2)', strokeWidth: 1, opacity: 0, pointerEvents: 'none' } });
    const ring = s('circle', { r: 6, style: { fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2.5, opacity: 0, pointerEvents: 'none' } });
    svg.append(cross, ring);
    const hit = s('rect', { x: padL - 10, y: padT, width: iw + 20, height: ih, class: 'hit' });
    const nearest = cx => { let bi = 0, bd = Infinity; xy.forEach((p, i) => { const d = Math.abs(p[0] - cx); if (d < bd) { bd = d; bi = i; } }); return bi; };
    let focusIdx = points.length - 1;
    const showAt = (i, ev) => {
      focusIdx = i;
      const [px, py] = xy[i];
      cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.style.opacity = 1;
      ring.setAttribute('cx', px); ring.setAttribute('cy', py); ring.style.opacity = 1;
      const r = svg.getBoundingClientRect();
      const p = points[i];
      showTip(r.left + px, r.top + py, { title: fmtDate(p.date), rows: [{ value: money(p.value, cur), label: p.note || '' }] });
      setTipOwner({ hit, mark: null, chart: null });
    };
    const move = e => { const r = svg.getBoundingClientRect(); showAt(nearest(e.clientX - r.left), e); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', e => { e.stopPropagation(); move(e); });
    hit.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { cross.style.opacity = 0; ring.style.opacity = 0; hideTip(); } });
    hit.setAttribute('tabindex', '0');
    hit.addEventListener('focus', () => showAt(focusIdx));
    hit.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); showAt(Math.max(0, focusIdx - 1)); }
      if (e.key === 'ArrowRight') { e.preventDefault(); showAt(Math.min(points.length - 1, focusIdx + 1)); }
    });
    hit.addEventListener('blur', () => { cross.style.opacity = 0; ring.style.opacity = 0; hideTip(); });
    svg.appendChild(hit);
    return svg;
  }, height, label);
}

/* category bars (HTML) */
export function catBars(rows, cur, { prev = null, max = 8, gold = false, upIsGood = false, emptyText = 'Nothing spent in this period.', fillColor = null, onPick = null, active = null } = {}) {
  if (!rows.length) return h('div', { class: 'empty' }, emptyText);
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  const top = rows[0].value || 1;
  let list = rows;
  if (rows.length > max) {
    const rest = rows.slice(max - 1);
    list = rows.slice(0, max - 1).concat([{ key: '__rest', emoji: '➕', label: rest.length + ' more categories', value: rest.reduce((a, r) => a + r.value, 0), sub: rest.map(r => r.label).join(', ') }]);
  }
  return h('div', { class: 'cbars' }, list.map((r, i) => {
    let chip = null;
    if (prev && r.key !== '__rest') {
      const p = prev.get(r.key) || 0;
      if (p <= 0) chip = h('span', { class: 'chip neutral' }, 'new');
      else {
        const d = (r.value - p) / p * 100;
        if (Math.abs(d) < 1) chip = h('span', { class: 'chip neutral' }, 'same');
        else chip = h('span', { class: 'chip ' + ((d > 0) !== upIsGood ? 'bad' : 'good') }, (d > 0 ? '▲ ' : '▼ ') + Math.abs(d).toFixed(0) + '%');
      }
    }
    const fill = h('div', { class: 'cbar-fill grow-x' + (gold ? ' gold' : ''), style: { width: (r.value / top * 100).toFixed(1) + '%', animationDelay: (i * 60) + 'ms', ...(fillColor ? { background: fillColor } : {}) } });
    const row = h('div', { class: 'cbar' + (onPick ? ' pick' : '') + (active?.has(r.key) ? ' on' : ''), ...(onPick ? { role: 'button', tabindex: '0', title: 'Look inside ' + r.label,
      onclick: () => onPick(r), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(r); } } } : {}) },
      h('div', { class: 'cbar-top' },
        h('span', { class: 'cbar-emo emo', 'aria-hidden': 'true' }, r.emoji),
        h('div', { class: 'cbar-name' }, r.label, r.sub ? h('small', null, r.sub) : null),
        chip,
        h('span', { class: 'cbar-val' }, money(r.value, cur))),
      h('div', { class: 'cbar-track' },
        h('div', { class: 'cbar-bg' }, fill),
        h('span', { class: 'cbar-pct' }, Math.round(r.value / total * 100) + '%')));
    return row;
  }));
}

/* stacked part-to-whole bar */
export function stackBar(parts, fmt, { cols = true } = {}) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (!(total > 0)) return h('div', { class: 'empty' }, 'Nothing to show yet.');
  const bar = h('div', { class: 'stack grow-x', role: 'img', 'aria-label': parts.map(p => p.label + ' ' + Math.round(p.value / total * 100) + '%').join(', ') });
  parts.forEach(p => {
    if (!(p.value > 0)) return;
    const seg = h('div', { class: 'stack-seg', style: { flex: `${p.value} 1 0`, background: p.color } });
    bindTip(seg, () => ({ title: p.label, rows: [{ color: p.color, value: fmt(p.value), label: plainPct(p.value / total * 100) }] }));
    bar.appendChild(seg);
  });
  const legend = h('div', { class: 'legend' + (cols ? ' cols' : '') }, parts.map(p => h('div', { class: 'legend-row' },
    h('i', { class: 'swatch', style: { background: p.color } }),
    h('span', { class: 'lname' }, p.label),
    h('span', { class: 'lval' }, fmt(p.value)),
    h('span', { class: 'lpct' }, plainPct(p.value / total * 100)))));
  return h('div', null, bar, legend);
}

/* calendar heat map */
export function heatCalendar(from, to, effTo, byDate, cur, onPick = null, picked = null) {
  const grid = h('div', { class: 'heat' }, WEEKDAYS.map(d => h('div', { class: 'heat-dow' }, d.slice(0, 1))));
  let max = 0; byDate.forEach(v => { if (v > max) max = v; });
  let d = startOfWeek(from), i = 0;
  const end = shiftDays(startOfWeek(to), 6);
  while (d <= end) {
    if (d < from || d > to) grid.appendChild(h('div', { class: 'heat-cell blank', 'aria-hidden': 'true' }));
    else if (d > effTo) grid.appendChild(h('div', { class: 'heat-cell future', 'aria-hidden': 'true' }, h('span', { class: 'd' }, String(Number(d.slice(8))))));
    else {
      const v = byDate.get(d) || 0, t = max > 0 ? v / max : 0;
      const op = v > 0 ? 0.14 + 0.86 * t : 0;
      const cell = h('div', { class: 'heat-cell' + (op > 0.55 ? ' dark' : '') + (d === picked ? ' picked' : ''), style: { '--i': i } },
        h('span', { class: 'fill', style: { opacity: op } }),
        h('span', { class: 'd' }, String(Number(d.slice(8)))));
      const day = d;
      bindTip(cell, () => ({ title: fmtDay(day), rows: [{ value: money(v, cur), label: v > 0 ? 'spent' : 'nothing spent' }] }));
      if (onPick) pickable(cell, () => { hideTip(); onPick(day); });
      grid.appendChild(cell);
      i++;
    }
    d = shiftDays(d, 1);
  }
  const legend = h('div', { class: 'heat-legend' }, 'Less',
    [0.14, 0.35, 0.57, 0.78, 1].map(o => h('i', { style: { opacity: o } })), 'More');
  return h('div', null, grid, legend);
}

export function meter({ label, value, mark = null, markLabel = '', note, chip }) {
  const v = Math.max(0, Math.min(100, value));
  return h('div', { class: 'meter' },
    h('div', { class: 'meter-top' }, h('span', { class: 'meter-label' }, label), h('span', { class: 'meter-val' }, plainPct(value))),
    h('div', { class: 'meter-track', role: 'img', 'aria-label': label + ' ' + plainPct(value) + (mark !== null ? ', ' + markLabel + ' ' + mark + '%' : '') },
      h('div', { class: 'meter-fill grow-x', style: { width: v + '%' } }),
      mark !== null ? h('div', { class: 'meter-mark', style: { left: `calc(${mark}% - 1px)` }, title: markLabel }) : null),
    h('div', { class: 'meter-note' }, chip, note));
}

/* count-up for hero numbers */
export function countEl(value, fmt, cls = 'hero-num') {
  const el = h('span', { class: cls }, fmt(value));
  el._to = value; el._fmt = fmt; el.classList.add('count');
  return el;
}
export function countUp(el) {
  const to = el._to, fmt = el._fmt;
  if (!fmt || !Number.isFinite(to) || to === 0) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now(), dur = 900;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(to * e);
    if (k < 1) requestAnimationFrame(step); else el.textContent = fmt(to);
  };
  el.textContent = fmt(0);
  requestAnimationFrame(step);
}

/* columns stacked by series; hover a column to read every part */
export function stackChart({ items, series, cur, label, height = 230 }) {
  return chart((W, H) => {
    const padL = 50, padR = 8, padT = 12, padB = 26, iw = W - padL - padR, ih = H - padT - padB;
    const totals = items.map(x => x.parts.reduce((a, v) => a + v, 0));
    const max = Math.max(1, ...totals), step = niceStep(max, 4), yMax = Math.ceil(max / step) * step;
    const slot = iw / items.length, bw = Math.max(3, Math.min(34, slot * .66));
    const y = v => padT + ih - v / yMax * ih;
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'stk-svg' });
    for (let t = 0; t <= yMax + 1e-9; t += step) {
      svg.appendChild(s('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: t === 0 ? 'fl-axis' : 'fl-grid' }));
      svg.appendChild(s('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t, cur)));
    }
    const every = Math.ceil(items.length / Math.max(1, Math.floor(iw / 42)));
    const cols = items.map((it, i) => {
      const cx = padL + slot * i + slot / 2;
      if (i % every === 0) svg.appendChild(s('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, it.label));
      const g = s('g', { class: 'stk-col', style: { animationDelay: Math.min(600, i * 18) + 'ms' } });
      let acc = 0;
      it.parts.forEach((v, k) => {
        if (v <= 0) return;
        const top = y(acc + v), hgt = y(acc) - top;
        g.appendChild(s('rect', { x: cx - bw / 2, y: top, width: bw, height: Math.max(.5, hgt - (acc > 0 ? 1 : 0)), rx: Math.min(4, bw / 3), class: 'stk-seg', 'data-acct': series[k].id, style: { fill: series[k].color } }));
        acc += v;
      });
      svg.appendChild(g);
      return { g, cx };
    });
    const hit = s('rect', { x: padL, y: padT, width: iw, height: ih + padB, class: 'hit' });
    const show = e => {
      const rr = svg.getBoundingClientRect(), i = Math.max(0, Math.min(items.length - 1, Math.floor((e.clientX - rr.left - padL) / slot)));
      cols.forEach((c, k) => c.g.classList.toggle('dim', k !== i));
      const it = items[i];
      const rowsT = it.parts.map((v, k) => ({ v, k })).filter(x => x.v > 0).sort((a2, b2) => b2.v - a2.v).map(x => ({ color: series[x.k].color, value: it.texts ? it.texts[x.k] : money(x.v, cur), label: series[x.k].name }));
      if (rowsT.length > 1) rowsT.push({ value: money(totals[i], cur), label: 'in all, in ' + (SYM[cur] || cur) });
      showTip(rr.left + cols[i].cx, rr.top + y(totals[i]), { title: it.title, rows: rowsT.length ? rowsT : [{ value: money(0, cur), label: 'nothing this time' }] });
      setTipOwner({ hit, mark: null, chart: null });
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', e => { e.stopPropagation(); show(e); });
    hit.addEventListener('pointerleave', e => { cols.forEach(c => c.g.classList.remove('dim')); if (e.pointerType === 'mouse') hideTip(); });
    svg.appendChild(hit);
    return svg;
  }, height, label);
}

/* clicks on chart parts: a click with a mouse, two taps on a touch screen (the first shows the numbers) */
export function pickable(el, fn) {
  if (!fn) return;
  let armed = false, kind = null, timer = null;
  el.classList.add('pickable');
  el.addEventListener('pointerdown', e => {
    kind = e.pointerType;
    if (kind === 'mouse') return;
    if (armed) { armed = false; clearTimeout(timer); fn(); }
    else { armed = true; clearTimeout(timer); timer = setTimeout(() => { armed = false; }, 2500); }
  });
  el.addEventListener('click', () => { if (kind === 'mouse' || kind === null) fn(); kind = null; });
  el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
}
