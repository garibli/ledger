/* The Ask FD chat. */
import { SUPABASE_ANON, SUPABASE_URL, db, ico } from '../core/config.js';
import { ui } from '../core/state.js';
import { $, clear, h, s } from '../core/dom.js';
import { load, save } from '../core/storage.js';
import { toast } from '../ui/toast.js';
import { finePointer } from '../ui/sheet.js';
import { section } from '../ui/components.js';
import { fxId } from '../analysis/visuals.js';
import { aiContext } from './context.js';

/* ══════════════════════════ Ask FD: the chat ══════════════════════════
   A floating button on every page opens it; Analysis also has a box to start from.
   Questions go to the Supabase "ask" function, which adds the Gemini key and streams the answer back. */
const ASK_FN = SUPABASE_URL + '/functions/v1/ask';
const ASK_CODE_URL = 'https://github.com/garibli/ledger/blob/main/supabase/functions/ask/index.ts';
const ask = { el: null, busy: false, ctrl: null, search: load('ledger.askSearch', true), msgs: load('ledger.askChat', []).filter(m => m && m.text && !m.pending) };
const saveAsk = () => save('ledger.askChat', ask.msgs.filter(m => !m.pending && (m.text || m.error)).slice(-40).map(({ role, text, sources, note }) => ({ role, text, sources, note })));

function askIdeas() {
  const v = ui.view;
  const by = {
    invest: ['How is my portfolio doing?', 'How should I split my next deposit to get closer to 30% outside the US?', 'Any news this week on the funds I hold?', 'Which holding has done best and worst?'],
    gold: ['How much has my gold gained since I bought it?', 'What is the gold price today?', 'Is my gold under 20% of my investments?', 'Which piece was the best buy?'],
    networth: ['How has my net worth changed?', 'What is my net worth made of?', 'How much cash am I holding?', 'What would help my net worth grow fastest?'],
    trips: ['How much did my trips cost per day?', 'Which trip was the most expensive?', 'Help me plan a budget for my next trip', 'What did I spend most on while travelling?'],
    calendar: ['What is coming up this week?', 'Will my money last until the scholarship arrives?', 'Plan my week around my deadlines', 'Which birthdays are coming up?'],
    missions: ['Where did most of my money go this month?', 'Am I on track for my daily limit?', 'How much do I spend on subscriptions?', 'What should I watch this week?'],
  };
  return by[v] || ['Where did most of my money go this month?', 'Am I on track for my daily limit?', 'Where can I cut £100 a month?', 'Compare this month with last month'];
}

/* a small, safe markdown: everything is escaped first, then a few marks become tags */
function askMd(src) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => '<a href="' + u.replace(/"/g, '%22') + '" target="_blank" rel="noopener noreferrer">' + t + '</a>');
  const lines = String(src || '').replace(/\r/g, '').split('\n'), out = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (/^```/.test(ln)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push('<pre><code>' + esc(buf.join('\n')) + '</code></pre>'); continue; }
    if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = s => s.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(ln); i += 2; const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push('<div class="ask-table"><table><thead><tr>' + head.map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    const hd = ln.match(/^(#{1,4})\s+(.*)$/);
    if (hd) { out.push('<h4>' + inline(hd[2]) + '</h4>'); i++; continue; }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(ln)) {
      const ordered = /^\s*\d+[.)]\s+/.test(ln), items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      out.push((ordered ? '<ol>' : '<ul>') + items.map(x => '<li>' + inline(x) + '</li>').join('') + (ordered ? '</ol>' : '</ul>'));
      continue;
    }
    if (!ln.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\s*([-*•]|\d+[.)])\s+|\s*\|)/.test(lines[i])) para.push(lines[i++]);
    if (para.length) out.push('<p>' + para.map(inline).join('<br>') + '</p>'); else { out.push('<p>' + inline(ln) + '</p>'); i++; }
  }
  return out.join('');
}

function askOrb(size = '') { return h('span', { class: 'ask-orb ' + size, 'aria-hidden': 'true' }, cellSvg()); }

function buildAsk() {
  if (ask.el) return ask.el;
  const ta = h('textarea', { rows: 1, placeholder: 'Ask about your money…', 'aria-label': 'Your question', enterkeyhint: 'send' });
  const send = h('button', { type: 'submit', class: 'ask-send', 'aria-label': 'Send' });
  const body = h('div', { class: 'ask-body', 'aria-live': 'polite' });
  const web = h('button', { type: 'button', class: 'ask-tool ask-web', title: 'Search the web for live prices and news', 'aria-pressed': String(ask.search) }, h('span', { 'aria-hidden': 'true' }, '🌐'), h('span', { class: 'ask-web-l' }, 'Live web'));
  web.addEventListener('click', () => { ask.search = !ask.search; save('ledger.askSearch', ask.search); web.setAttribute('aria-pressed', String(ask.search)); toast(ask.search ? 'Live web search on' : 'Live web search off, answers use only your data'); });
  const fresh = h('button', { type: 'button', class: 'ask-tool', title: 'New chat', 'aria-label': 'New chat', onclick: () => { if (ask.busy) ask.ctrl?.abort(); ask.msgs = []; saveAsk(); paintAsk(); ta.focus(); } }, ico('plus'));
  const close = h('button', { type: 'button', class: 'ask-tool', title: 'Close', 'aria-label': 'Close', onclick: () => closeAsk() }, '✕');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 150) + 'px'; send.classList.toggle('ready', !!ta.value.trim()); };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  const form = h('form', { class: 'ask-foot', onsubmit: e => { e.preventDefault(); if (ask.busy) { ask.ctrl?.abort(); return; } const q = ta.value; ta.value = ''; grow(); askSend(q); } },
    h('div', { class: 'ask-input' }, ta, send),
    h('div', { class: 'ask-fine' }, 'Gemini reads your ledger to answer. It can be wrong, so check before you act.'));
  const panel = h('aside', { class: 'ask', role: 'dialog', 'aria-label': 'Ask FD, your money assistant' },
    h('header', { class: 'ask-head' }, askOrb(),
      h('div', { class: 'ask-id' }, h('b', null, 'Ask FD'), h('span', { class: 'ask-sub' }, h('i', { class: 'ask-dot', 'aria-hidden': 'true' }), 'Gemini, reading your ledger')),
      web, fresh, close),
    body, form);
  const wrap = h('div', { class: 'ask-wrap', id: 'askWrap' }, h('div', { class: 'ask-back', onclick: () => closeAsk() }), panel);
  document.body.appendChild(wrap);
  ask.el = { wrap, panel, body, ta, send, web };
  paintAsk();
  return ask.el;
}
export function openAsk(prefill) {
  const el = buildAsk();
  if (el.wrap.classList.contains('open')) { if (prefill) { el.ta.value = prefill; el.ta.dispatchEvent(new Event('input')); } el.ta.focus(); return; }
  el.wrap.classList.add('open'); document.body.classList.add('ask-open');
  paintAsk(); el.body.scrollTop = el.body.scrollHeight;
  if (prefill) { el.ta.value = prefill; el.ta.dispatchEvent(new Event('input')); }
  setTimeout(() => { if (finePointer() || prefill === undefined) el.ta.focus({ preventScroll: true }); }, 320);
}
function closeAsk() {
  if (!ask.el) return;
  ask.el.wrap.classList.remove('open'); document.body.classList.remove('ask-open');
  $('askFab')?.focus({ preventScroll: true });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ask.el?.wrap.classList.contains('open') && !document.querySelector('.sheet-wrap.open, .aur-cmd-wrap')) closeAsk(); });

function askSetupCard(kind) {
  return h('div', { class: 'ask-setup' },
    h('div', { class: 'ask-setup-t' }, kind === 'key' ? '🔑 One step left: add your Gemini key' : '🛠️ The assistant is not set up yet'),
    h('ol', null,
      kind === 'key' ? null : h('li', null, 'In Supabase open ', h('b', null, 'Edge Functions'), ', press ', h('b', null, 'Deploy a new function'), ', then ', h('b', null, 'Via Editor'), '. Name it ', h('code', null, 'ask'), ', paste ', h('a', { href: ASK_CODE_URL, target: '_blank', rel: 'noopener' }, 'this code'), ' and press Deploy.'),
      h('li', null, 'In ', h('b', null, 'Edge Functions'), ', open ', h('b', null, 'Secrets'), ' and add ', h('code', null, 'GEMINI_API_KEY'), ' with your key from Google AI Studio.'),
      h('li', null, 'Come back here and ask again.')));
}
function paintAskMsg(m, node) {
  clear(node);
  if (m.role === 'user') { node.className = 'ask-msg me'; node.appendChild(h('div', { class: 'ask-bubble' }, m.text)); return; }
  node.className = 'ask-msg ai' + (m.pending ? ' pending' : '');
  const col = h('div', { class: 'ask-col' });
  node.append(askOrb('sm'), col);
  if (m.pending && !m.text) col.appendChild(h('div', { class: 'ask-think' }, h('span', { class: 'ask-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: 'ask-think-l' }, m.searching ? 'Searching the web…' : 'Reading your ledger…')));
  if (m.text) { const md = h('div', { class: 'ask-md' + (m.pending ? ' streaming' : '') }); md.innerHTML = askMd(m.text); col.appendChild(md); }
  if (m.note) col.appendChild(h('div', { class: 'ask-note' }, 'ℹ️ ' + m.note));
  if (m.error) col.appendChild(h('div', { class: 'ask-err' }, h('span', null, '⚠️ ' + m.error), h('button', { type: 'button', class: 'btn btn-ghost sm', onclick: () => askRetry() }, 'Try again')));
  if (m.setup) col.appendChild(askSetupCard(m.setup));
  if (m.sources?.length) col.appendChild(h('div', { class: 'ask-src' }, h('span', { class: 'ask-src-l' }, 'Sources'), ...m.sources.map(s => h('a', { href: s.uri, target: '_blank', rel: 'noopener noreferrer', class: 'ask-chip', title: s.title }, '🔗 ' + String(s.title).replace(/^www\./, '').slice(0, 32)))));
  if (!m.pending && m.text) {
    const copy = h('button', { type: 'button', class: 'ask-act', title: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(m.text); toast('Copied'); } catch { toast('Could not copy', 'error'); } } }, '⧉ Copy');
    const last = ask.msgs[ask.msgs.length - 1] === m;
    col.appendChild(h('div', { class: 'ask-acts' }, copy, last ? h('button', { type: 'button', class: 'ask-act', title: 'Ask again', onclick: () => askRetry() }, '↻ Again') : null));
  }
}
function paintAsk() {
  const el = ask.el; if (!el) return;
  clear(el.body);
  el.send.classList.toggle('busy', ask.busy);
  el.send.setAttribute('aria-label', ask.busy ? 'Stop' : 'Send');
  el.panel.classList.toggle('busy', ask.busy);
  if (!ask.msgs.length) {
    el.body.appendChild(h('div', { class: 'ask-hello' },
      askOrb('lg'),
      h('div', { class: 'ask-hello-t' }, 'Ask me about your money'),
      h('div', { class: 'ask-hello-s' }, 'I can see your spending, daily limit, investments, gold, accounts and trips. With live web on, I can check today\'s prices and news too.'),
      h('div', { class: 'ask-ideas' }, ...askIdeas().map((q, i) => h('button', { type: 'button', class: 'ask-idea', style: { '--i': i }, onclick: () => askSend(q) }, h('span', null, q), h('b', { 'aria-hidden': 'true' }, '↗'))))));
    return;
  }
  ask.msgs.forEach(m => { const n = h('div'); m._node = n; paintAskMsg(m, n); el.body.appendChild(n); });
}
let askPaintRaf = 0;
function paintAskLive(m) {
  if (askPaintRaf) return;
  askPaintRaf = requestAnimationFrame(() => {
    askPaintRaf = 0; const b = ask.el?.body; if (!b || !m._node) return;
    const near = b.scrollHeight - b.scrollTop - b.clientHeight < 120;
    paintAskMsg(m, m._node);
    if (near) b.scrollTop = b.scrollHeight;
  });
}

async function askSend(q) {
  q = String(q || '').trim();
  if (!q || ask.busy) return;
  openAsk();
  ask.msgs.push({ role: 'user', text: q });
  const m = { role: 'model', text: '', pending: true };
  ask.msgs.push(m);
  ask.busy = true; paintAsk(); ask.el.body.scrollTop = ask.el.body.scrollHeight;
  const searchTimer = ask.search ? setTimeout(() => { if (m.pending && !m.text) { m.searching = true; paintAskLive(m); } }, 1600) : 0;
  const history = ask.msgs.filter(x => x !== m && !x.error && x.text).slice(-16).map(x => ({ role: x.role, text: x.text }));
  try {
    const { data: { session } } = await db.auth.getSession();
    if (!session) throw new Error('Please sign in again.');
    ask.ctrl = new AbortController();
    const res = await fetch(ASK_FN, { method: 'POST', signal: ask.ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE_ANON },
      body: JSON.stringify({ messages: history, context: aiContext(), search: ask.search }) });
    if (!res.ok) {
      let j = {}; try { j = await res.json(); } catch { /* not json */ }
      if (res.status === 404) m.setup = 'deploy';
      else if (j.error === 'no_key') m.setup = 'key';
      else m.error = j.message || j.msg || 'The assistant answered with error ' + res.status + '.';
    } else {
      const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, k); buf = buf.slice(k + 2);
          const line = block.split('\n').find(l => l.startsWith('data:')); if (!line) continue;
          let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
          if (ev.t === 'text') { m.text += ev.v; m.searching = false; }
          else if (ev.t === 'sources') m.sources = ev.v;
          else if (ev.t === 'note') m.note = ev.v;
          else if (ev.t === 'error') m.error = ev.v;
          else if (ev.t === 'meta') m.model = ev.model;
          paintAskLive(m);
        }
      }
      if (!m.text && !m.error) m.error = 'Gemini sent an empty answer. Try asking again.';
    }
  } catch (e) {
    if (e.name === 'AbortError') m.note = m.text ? 'Stopped.' : 'Stopped before an answer came.';
    else if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(e.message)) { m.error = navigator.onLine === false ? 'You are offline.' : 'Could not reach the assistant.'; if (navigator.onLine !== false) m.setup = 'deploy'; }
    else m.error = e.message;
  }
  clearTimeout(searchTimer);
  m.pending = false; m.searching = false; ask.busy = false; ask.ctrl = null;
  if (m.error && m.setup) m.error = m.error + ' If you have not set it up yet, here is how.';
  paintAsk(); saveAsk();
  const b = ask.el?.body; if (b) b.scrollTop = b.scrollHeight;
}
function askRetry() {
  if (ask.busy) return;
  let i = ask.msgs.length - 1;
  while (i >= 0 && ask.msgs[i].role !== 'user') i--;
  if (i < 0) return;
  const q = ask.msgs[i].text;
  ask.msgs = ask.msgs.slice(0, i);
  askSend(q);
}

/* the box at the bottom of Analysis */
export function askSection() {
  const input = h('input', { type: 'text', class: 'ask-mini-in', placeholder: 'Ask anything about your money…', 'aria-label': 'Ask FD', enterkeyhint: 'send' });
  const go = () => { const q = input.value.trim(); if (q) { input.value = ''; askSend(q); } else openAsk(); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  return section('Ask FD', 'Your money assistant. It reads your ledger, and with live web on it can check today\'s prices and news.',
    h('div', { class: 'panel ask-card' },
      h('div', { class: 'ask-mini' }, askOrb(), input, h('button', { type: 'button', class: 'ask-send ready', 'aria-label': 'Ask', onclick: go })),
      h('div', { class: 'ask-mini-ideas' }, ...askIdeas().slice(0, 3).concat(['How is my portfolio doing?']).filter((q, i, a) => a.indexOf(q) === i).map(q => h('button', { type: 'button', class: 'chip ask-mini-chip', onclick: () => askSend(q) }, '✨ ' + q)))));
}
/* the button that floats on every page */
export function mountAskFab() {
  if ($('askFab')) return;
  const fab = h('button', { id: 'askFab', class: 'ask-fab', 'aria-label': 'Ask FD, your money assistant', title: 'Ask FD', onclick: () => openAsk() }, askOrb(), h('span', { class: 'ask-fab-l' }, 'Ask FD'));
  ($('app') || document.body).appendChild(fab);
}

/* the Ask FD mark: a small living cell. Soft arms push out of a jelly body and melt back in
   (a "goo" filter joins them), a nucleus drifts inside, a few particles stream around it.
   It moves faster and reaches further while Ask FD is thinking, and leans out when you hover. */
/* cells off screen rest, and so does all ambient motion while you scroll */
const cellSeen = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('off', !e.isIntersecting)), { rootMargin: '40px' }) : null;
(() => {
  let tm = 0;
  addEventListener('scroll', () => {
    const r = document.documentElement;
    if (!tm) r.classList.add('scrolling');
    clearTimeout(tm); tm = setTimeout(() => { r.classList.remove('scrolling'); tm = 0; }, 180);
  }, { passive: true, capture: true });
})();
const CELL_ARMS = [[0, 9.5, 0], [72, 11.5, 1.6], [144, 8.7, 3.1], [216, 12.3, .8], [288, 10.1, 2.4]];   // angle, seconds, delay
function cellSvg() {
  const g = fxId('cg'), f = fxId('cf');
  const stop = (o, c) => s('stop', { offset: o, style: { stopColor: c } });
  const arms = CELL_ARMS.map(([deg, dur, delay], i) => {
    const a = deg * Math.PI / 180;
    return s('circle', { class: 'cell-arm', r: i % 2 ? 10 : 11.5, cx: (Math.cos(a) * 12).toFixed(1), cy: (Math.sin(a) * 12).toFixed(1),
      style: { '--dx': (Math.cos(a) * 17).toFixed(2), '--dy': (Math.sin(a) * 17).toFixed(2), '--dur': dur + 's', animationDelay: -delay + 's' } });
  });
  const svg = s('svg', { class: 'cell', viewBox: '-50 -50 100 100', 'aria-hidden': 'true', focusable: 'false' },
    s('defs', null,
      s('radialGradient', { id: g, cx: 0, cy: 0, r: 46, fx: -9, fy: -11, gradientUnits: 'userSpaceOnUse' },
        stop('0%', 'var(--cell-core)'), stop('38%', 'var(--cell-1)'), stop('72%', 'var(--cell-2)'), stop('100%', 'var(--cell-3)')),
      s('filter', { id: f, x: '-30%', y: '-30%', width: '160%', height: '160%', 'color-interpolation-filters': 'sRGB' },
        s('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 4.6, result: 'b' }),
        s('feColorMatrix', { in: 'b', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 15 -6.2' }))),
    s('g', { class: 'cell-spin' },
      s('g', { filter: `url(#${f})`, fill: `url(#${g})` },
        s('circle', { class: 'cell-body', r: 26 }),
        s('circle', { class: 'cell-lobe l1', r: 15, cx: 8, cy: -6 }),
        s('circle', { class: 'cell-lobe l2', r: 13, cx: -9, cy: 8 }),
        ...arms),
      s('ellipse', { class: 'cell-flow', rx: 15, ry: 9, cx: -4, cy: 2 }),
      s('circle', { class: 'cell-nuc', r: 7.5 }),
      s('circle', { class: 'cell-nucleolus', r: 2.6 }),
      s('circle', { class: 'cell-org o1', r: 1.9 }),
      s('circle', { class: 'cell-org o2', r: 1.5 }),
      s('circle', { class: 'cell-org o3', r: 1.2 })),
    s('ellipse', { class: 'cell-shine', rx: 8, ry: 4.6, cx: -9, cy: -13, transform: 'rotate(-28 -9 -13)' }));
  cellSeen?.observe(svg);
  return svg;
}
