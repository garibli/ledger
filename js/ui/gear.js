/* The gear between pages: the blocks of the old page fly in and become its teeth, it turns while the
   new page is built, then it throws the blocks of the new page to their places. */

/* times in milliseconds. All together about 2.2 seconds. Make them smaller for a faster change */
const COLLECT = 550, TURN = 250, SCATTER = 950;
const TEETH = 10, TAU = Math.PI * 2;
const SVGNS = 'http://www.w3.org/2000/svg';

let run = null;   // the change that is happening now
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = p => p * p * (3 - 2 * p);
/* two frames, so the new page is really drawn before it moves. The timer is for a tab you just left */
const drawn = () => Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), wait(250)]);

/* how far the gear has turned after t ms: slow at first, fast once it is full */
const STEP = 25, LAST = 4500;
const turned = (() => {
  const a = [0];
  for (let t = STEP; t <= LAST; t += STEP) a.push(a[a.length - 1] + (1.1 + 5.9 * smooth(clamp((t - COLLECT * .45) / (COLLECT * .6), 0, 1))) * STEP / 1000);
  return a;
})();
const angleAt = t => { const x = clamp(t / STEP, 0, turned.length - 1.001), i = Math.floor(x); return turned[i] + (turned[i + 1] - turned[i]) * (x - i); };

/* the blocks you can see now. Plain wrappers are opened, so cards move one by one; a card itself stays in one piece */
function blocksOf(view, top, bottom, most) {
  const seen = el => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && r.bottom > top && r.top < bottom && getComputedStyle(el).visibility !== 'hidden';
  };
  const kidsOf = el => {
    if (el instanceof SVGElement || el.children.length === 0 || el._plain === false) return null;
    const cs = getComputedStyle(el);
    const painted = cs.backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) || cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth) > 0 || cs.overflowX !== 'visible';
    if (painted || [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())) return null;
    const kids = [...el.children].filter(seen);
    return kids.length && kids.every(k => !/^(inline|contents)$/.test(getComputedStyle(k).display)) ? kids : null;
  };
  const area = el => { const r = el.getBoundingClientRect(); return r.width * (Math.min(r.bottom, bottom) - Math.max(r.top, top)); };
  let open = [...view.children].filter(seen).map(el => ({ el, a: area(el) }));
  const done = [];
  while (open.length) {
    open.sort((x, y) => y.a - x.a);
    const { el } = open.shift(), kids = kidsOf(el);
    if (kids && done.length + open.length + kids.length <= most) kids.forEach(k => open.push({ el: k, a: area(k) }));
    else done.push(el);
  }
  return done.map(el => {
    const r = el.getBoundingClientRect(), t = Math.max(r.top, top), b = Math.min(r.bottom, bottom);
    const cut = r.height > (bottom - top) * 1.2;      // a very long list: move only the part on screen
    return { el, x: r.left + r.width / 2, y: cut ? (t + b) / 2 : r.top + r.height / 2, size: Math.max(r.width, cut ? b - t : r.height), cut: cut ? [t - r.top, r.bottom - b] : null };
  });
}

function build(size) {
  const el = (n, at) => { const e = document.createElementNS(SVGNS, n); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const box = document.createElement('div'); box.className = 'gear'; box.setAttribute('aria-hidden', 'true');
  box.style.width = box.style.height = size + 'px';
  const wheel = document.createElement('div'); wheel.className = 'gear-wheel';
  const svg = el('svg', { viewBox: '-50 -50 100 100' });
  const teeth = Array.from({ length: TEETH }, (_, i) => {
    const g = el('g', { transform: `rotate(${i * 360 / TEETH})` });
    const t = el('path', { class: 'gear-tooth', d: 'M31 -9 L45.5 -5.6 Q48 -5 48 -2.6 L48 2.6 Q48 5 45.5 5.6 L31 9 Z' });
    g.appendChild(t); svg.appendChild(g); return t;
  });
  const body = el('g', { class: 'gear-body' });
  body.append(
    el('path', { 'fill-rule': 'evenodd', d: 'M36 0A36 36 0 1 1 -36 0A36 36 0 1 1 36 0ZM21 0A21 21 0 1 0 -21 0A21 21 0 1 0 21 0Z' }),
    el('path', { d: 'M-3.2 -23H3.2V23H-3.2Z' }), el('path', { d: 'M-3.2 -23H3.2V23H-3.2Z', transform: 'rotate(60)' }), el('path', { d: 'M-3.2 -23H3.2V23H-3.2Z', transform: 'rotate(120)' }),
    el('circle', { r: 9 }), el('circle', { class: 'gear-hole', r: 4 }));
  svg.appendChild(body); wheel.appendChild(svg);
  const glow = document.createElement('div'); glow.className = 'gear-glow';
  box.append(glow, wheel);
  return { box, wheel, glow, body, teeth };
}

/* the way between a block's place and its tooth: a curl that gets smaller toward the gear.
   out = false flies in, out = true flies out */
function fly(b, c, tooth, R, from, ms, out) {
  const dx = b.x - c.x, dy = b.y - c.y, far = Math.hypot(dx, dy), a0 = far > 4 ? Math.atan2(dy, dx) : tooth - .8 * (out ? -1 : 1);
  let turn = (tooth - a0) % TAU;                                   // always curl the way the gear turns
  if (out) { while (turn > 0) turn -= TAU; while (turn <= -TAU) turn += TAU; } else { while (turn < 0) turn += TAU; while (turn >= TAU) turn -= TAU; }
  const small = clamp(20 / b.size, .008, 1), N = 18, frames = [];
  for (let i = 0; i <= N; i++) {
    const p = i / N, q = out ? Math.pow(1 - p, 3) : Math.pow(p, 2.1);        // q: 0 at its place, 1 on the gear
    const s = out ? Math.pow(1 - p, 2.4) : Math.pow(p, 1.5);
    const r = far + (R - far) * q, a = a0 + turn * (out ? Math.pow(1 - p, 2) : Math.pow(p, 1.7));
    const x = Math.cos(a) * r - dx, y = Math.sin(a) * r - dy;
    frames.push({ transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${(clamp(turn, -1.1, 1.1) * s).toFixed(3)}rad) scale(${Math.pow(small, s).toFixed(4)})`,
      opacity: s > .82 ? +clamp((1 - s) / .18, 0, 1).toFixed(3) : 1 });
  }
  if (b.cut) { b.el.style.clipPath = `inset(${b.cut[0]}px -40px ${b.cut[1]}px)`; b.el.style.transformOrigin = `50% ${b.y - b.el.getBoundingClientRect().top}px`; }
  const an = b.el.animate(frames, { duration: ms, fill: out ? 'backwards' : 'both' });
  an.startTime = from;
  return an;
}
const uncut = list => list.forEach(b => { if (b.cut) { b.el.style.clipPath = ''; b.el.style.transformOrigin = ''; } });

/* each block gets the free tooth it can reach with the shortest curl */
function toothFor(free, a0, spin, dir) {
  if (!free.length) for (let i = 0; i < TEETH; i++) free.push(i);
  let best = 0, cost = Infinity;
  free.forEach((t, k) => {
    const d = (((t * TAU / TEETH + spin - a0) * dir) % TAU + TAU) % TAU, v = Math.abs(d - .9);
    if (v < cost) { cost = v; best = k; }
  });
  return free.splice(best, 1)[0];
}

/* stop now, for example when you press another page before this one is finished */
export function stopGear() {
  if (!run) return;
  const r = run; run = null;
  r.anims.forEach(a => a.cancel()); uncut(r.blocks);
  r.gear.box.remove();
  document.documentElement.classList.remove('gearing', 'gear-in', 'gear-hold');
}
export const gearBusy = () => !!run;

/* swap() shows the new page and returns its element */
export async function gearChange(oldView, swap) {
  stopGear();
  const root = document.documentElement, phone = innerWidth < 1024, most = phone ? 16 : 26;
  const main = document.querySelector('main').getBoundingClientRect();
  const bar = document.getElementById('topbar'), dock = document.getElementById('dock');
  const top = bar?.offsetHeight ? bar.offsetHeight : 0, bottom = dock?.offsetHeight ? dock.getBoundingClientRect().top : innerHeight;
  const c = { x: main.left + main.width / 2, y: (top + bottom) / 2 };
  const size = phone ? 128 : 164, R = size * .41;
  const gear = build(size), me = run = { gear, anims: [], blocks: [] };
  const add = a => { me.anims.push(a); return a; };
  gear.box.style.left = c.x + 'px'; gear.box.style.top = c.y + 'px';

  try {
    const old = blocksOf(oldView, 0, innerHeight, most);
    me.blocks = old;
    document.body.appendChild(gear.box);
    root.classList.add('gearing', 'gear-in');
    const T0 = document.timeline.currentTime ?? performance.now();
    const at = (el, frames, from, ms, easing = 'linear', fill = 'both') => { const a = add(el.animate(frames, { duration: ms, easing, fill })); a.startTime = T0 + from; return a; };

    /* the wheel */
    at(gear.wheel, turned.map(a => ({ transform: `rotate(${a.toFixed(4)}rad)` })), 0, LAST);
    at(gear.body, [{ transform: 'scale(0)' }, { transform: 'scale(1.08)', offset: .7 }, { transform: 'scale(1)' }], 60, 380, 'ease-out');
    at(gear.glow, [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], 100, COLLECT, 'ease-in');

    /* 1. collect: the nearest blocks go first */
    old.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
    let free = [];
    const lands = old.map((b, i) => {
      const k = old.length > 1 ? i / (old.length - 1) : 1, from = k * COLLECT * .3, land = COLLECT * (.68 + .3 * k);
      const spin = angleAt(land), tooth = toothFor(free, Math.atan2(b.y - c.y, b.x - c.x), spin, 1);
      b.an = add(fly(b, c, tooth * TAU / TEETH + spin, R, T0 + from, land - from, false));
      return { tooth, land };
    });
    /* a tooth pops out when its block lands. Teeth with no block come with the others */
    gear.teeth.forEach((t, i) => {
      const land = lands.find(l => l.tooth === i)?.land ?? COLLECT * (.7 + .28 * i / TEETH);
      at(t, [{ transform: 'scaleX(.2)', opacity: 0 }, { transform: 'scaleX(1.25)', opacity: 1, offset: .55 }, { transform: 'scaleX(1)', opacity: 1 }], land - 60, 200, 'ease-out');
    });
    await wait(COLLECT);
    if (run !== me) return;

    /* 2. turn: the new page is built now, while the gear hides the work */
    root.classList.remove('gear-in'); root.classList.add('gear-hold');
    const view = swap();
    old.forEach(b => b.an.cancel()); uncut(old); me.blocks = [];
    await drawn();
    if (run !== me) return;

    /* 3. scatter */
    const now = (document.timeline.currentTime ?? performance.now()) - T0, go = Math.max(COLLECT + TURN, now + 40);
    view.querySelectorAll('.rv').forEach(e => { const r = e.getBoundingClientRect(); if (r.top < innerHeight) e.classList.add('rv-in'); });
    const fresh = blocksOf(view, 0, innerHeight, most);
    me.blocks = fresh;
    free = [];
    fresh.sort((a, b) => a.y - b.y || a.x - b.x);
    const gone = fresh.map((b, i) => {
      const from = go + (fresh.length > 1 ? i / (fresh.length - 1) : 0) * SCATTER * .32;
      const spin = angleAt(from), tooth = toothFor(free, Math.atan2(b.y - c.y, b.x - c.x), spin, -1);
      add(fly(b, c, tooth * TAU / TEETH + spin, R, T0 + from, SCATTER * .68, true));
      return { tooth, from };
    });
    root.classList.remove('gear-hold');
    gear.teeth.forEach((t, i) => {
      const from = gone.find(g => g.tooth === i)?.from ?? go + SCATTER * .32 * i / TEETH;
      at(t, [{ transform: 'scaleX(1)', opacity: 1 }, { transform: 'scaleX(.1)', opacity: 0 }], from, 140, 'ease-in', 'forwards');
    });
    at(gear.body, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.1)', opacity: 1, offset: .3 }, { transform: 'scale(0)', opacity: 0 }], go + SCATTER * .26, 330, 'ease-in', 'forwards');
    at(gear.glow, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.9)' }], go, SCATTER * .55, 'ease-out', 'forwards');
    await wait(go + SCATTER - now + 30);
  } finally {
    if (run === me) stopGear();
  }
}
