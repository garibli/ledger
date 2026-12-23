/* The welcome animation. */
import { ui } from '../core/state.js';
import { $, h } from '../core/dom.js';
import { dateOf, todayStr } from '../core/dates.js';
import { renderView } from '../core/data.js';
import { greeting } from '../pages/home.js';

/* ══════════════════════════ the welcome ══════════════════════════
   Each time the app is opened or refreshed: the greeting writes itself in the middle of an empty screen,
   the date fades in under it, then the greeting glides into its place at the top left while the
   home cards, the menu and the buttons fly out from the middle to where they live.
   It waits for the data, so the page it reveals is complete. A click or a key skips it. */
export const welcome = (() => {
  let state = 'off', wrap = null, titleEl = null, dateEl = null, started = 0, dataReady = false, afterFns = [], anims = [], holdTimer = 0, capTimer = 0;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MIN_SHOW = 2150;     // the greeting is on screen at least this long, so the light can run through every letter
  const MAX_WAIT = 8000;     // if the data is very slow, go anyway

  let played = false;            // once per page load: every time the app is opened or refreshed
  function wanted() { return !played && !calm(); }
  function start() {
    if (state !== 'off' || !wanted()) return false;
    played = true;
    state = 'intro'; started = performance.now(); dataReady = false;
    document.documentElement.classList.add('welcoming');
    const text = greeting();
    titleEl = h('h1', { class: 'home-title wl-title', 'aria-label': text },
      ...[...text].map((ch, i) => h('span', { class: 'wl-ch' + (ch === ' ' ? ' sp' : ''), style: { '--i': i }, 'data-ch': ch === ' ' ? '' : ch, 'aria-hidden': 'true' }, ch === ' ' ? '\u00a0' : ch)));
    dateEl = h('div', { class: 'home-date wl-date' }, dateOf(todayStr()).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }));
    wrap = h('div', { class: 'welcome wl-wait', role: 'presentation' },
      h('div', { class: 'wl-glow', 'aria-hidden': 'true' }),
      h('div', { class: 'wl-stack' }, h('div', { class: 'wl-tbox' }, titleEl), dateEl));
    document.body.appendChild(wrap);
    /* start the letters once the greeting's font is in (or after half a second at most) */
    const goLetters = () => wrap?.classList.remove('wl-wait');
    Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise(r => setTimeout(r, 500))]).then(() => requestAnimationFrame(goLetters));
    const skip = () => finish(true);
    wrap.addEventListener('pointerdown', skip, { once: true });
    window.addEventListener('keydown', skip, { once: true });
    holdTimer = setTimeout(() => wrap?.classList.add('wl-hold'), MIN_SHOW + 200);   // still loading: the greeting breathes
    capTimer = setTimeout(() => { dataReady = true; go(); }, MAX_WAIT);
    return true;
  }
  /* called when the first load is done; fn runs once the page is revealed */
  function afterLoad(fn) {
    if (state === 'off' || state === 'done') { fn?.(); return; }
    if (fn) afterFns.push(fn);
    dataReady = true;
    const wait = MIN_SHOW - (performance.now() - started);
    if (wait > 0) setTimeout(go, wait); else go();
  }

  function go() {
    if (state !== 'intro' || !dataReady) return;
    state = 'fly';
    clearTimeout(holdTimer); clearTimeout(capTimer);
    wrap.classList.remove('wl-hold');
    document.documentElement.classList.add('wl-landing');   // ambient motion and glass blur rest while it lands
    renderView(ui.view);                                    // built now, in the pause, fresh so its own small intros play as it lands
    /* the rebuild is the only heavy moment: let it finish and paint before anything starts moving */
    requestAnimationFrame(() => requestAnimationFrame(fly));
  }
  function fly() {
    if (state !== 'fly' || !wrap) return;
    const lite = document.documentElement.classList.contains('lite');
    const onHome = ui.view === 'home';
    const root = $('view-' + ui.view);
    const realT = onHome ? root.querySelector('.home-hello .home-title') : null, realD = onHome ? root.querySelector('.home-hello .home-date') : null;
    document.documentElement.classList.remove('welcoming');
    const E = 'cubic-bezier(.16,1,.3,1)', vw = innerWidth, vh = innerHeight, cx = vw / 2, cy = vh * .46;

    /* 1. the greeting glides into its place (or lifts away on other pages) */
    const tb = wrap.querySelector('.wl-tbox'), r0 = tb.getBoundingClientRect(), d0 = dateEl.getBoundingClientRect();
    if (realT) {
      const r1 = realT.getBoundingClientRect(), d1 = realD.getBoundingClientRect(), k = r1.height / r0.height;
      anims.push(tb.animate([{ transform: 'none' }, { transform: `translate(${r1.left - r0.left}px, ${r1.top - r0.top}px) scale(${k})` }], { duration: 950, easing: E, fill: 'forwards' }));
      anims.push(dateEl.animate([{ transform: 'none' }, { transform: `translate(${d1.left - d0.left}px, ${d1.top - d0.top}px) scale(${d1.height / d0.height})` }], { duration: 950, delay: 40, easing: E, fill: 'forwards' }));
    } else {
      anims.push(wrap.querySelector('.wl-stack').animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-40px) scale(.9)', opacity: 0 }], { duration: 700, easing: E, fill: 'forwards' }));
    }
    anims.push(wrap.querySelector('.wl-glow').animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 1000, easing: 'ease-out', fill: 'forwards' }));

    /* 2. everything else flies out from the middle to its place, nearest first */
    const parts = [...root.querySelectorAll('.home-cur, .month-card, .tile, .panel, .list, .stats, .section, .page-head, .callout, .an-tools, .datebar')]
      .filter((el, i, all) => !all.some(o => o !== el && o.contains(el)) && !el.contains(realT) && el.getBoundingClientRect().top < vh + 40);
    parts.sort((a, b) => dist(a) - dist(b));
    function dist(el) { const r = el.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy); }
    parts.forEach((el, i) => {
      const r = el.getBoundingClientRect(), dx = (cx - (r.left + r.width / 2)) * .55, dy = (cy - (r.top + r.height / 2)) * .55;
      /* only transform and opacity: the graphics chip moves these on its own, so it stays smooth on phones */
      anims.push(el.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(.8)`, opacity: 0 },
        { transform: 'none', opacity: 1 }], { duration: 1050, delay: 160 + i * (lite ? 55 : 70), easing: E, fill: 'backwards' }));
    });
    /* the menu and the floating buttons come in from their edges */
    const edge = (el, from, delay) => { if (el && el.offsetParent !== null) anims.push(el.animate([{ transform: from, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 900, delay, easing: E, fill: 'backwards' })); };
    edge(document.querySelector('.rail'), 'translateX(-110%)', 260);
    edge(document.querySelector('.topbar'), 'translateY(-100%)', 200);
    edge($('dock'), 'translateY(140%)', 380);
    edge($('askFab'), 'scale(.2)', 900);

    const total = Math.max(1150, 160 + parts.length * 70 + 1050);
    setTimeout(() => finish(false), total);
    setTimeout(() => { realT && (realT.style.opacity = '1'); realD && (realD.style.opacity = '1'); wrap?.classList.add('wl-out'); }, 930);
  }

  function finish(skipped) {
    if (state === 'off' || state === 'done') return;
    const wasIntro = state === 'intro';
    state = 'done';
    clearTimeout(holdTimer); clearTimeout(capTimer);
    if (skipped) anims.forEach(a => { try { a.finish(); } catch { /* gone */ } });
    anims.forEach(a => { try { a.cancel(); } catch { /* gone */ } }); anims = [];
    document.documentElement.classList.remove('welcoming', 'wl-landing');
    document.querySelectorAll('.home-hello .home-title, .home-hello .home-date').forEach(el => el.style.opacity = '');
    const w = wrap; wrap = null;
    if (w) { w.classList.add('wl-out'); setTimeout(() => w.remove(), 300); }
    if (wasIntro && !dataReady) { /* skipped while loading: the page shows as soon as data is in */ }
    const fns = afterFns; afterFns = []; fns.forEach(fn => fn());
  }
  return { start, afterLoad, active: () => state === 'intro' || state === 'fly', holding: () => state === 'intro' };
})();
