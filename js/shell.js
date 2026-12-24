/* The frame every page shares: sign in screen, top bar, side menu, phone dock and an empty place for each page.
   It lives here once, so a change to the menu does not have to be made in ten html files. */
if (!document.startViewTransition) document.body.classList.add('no-vt');
document.currentScript.insertAdjacentHTML('beforebegin', `
<!-- ═════════════ LOGIN ═════════════ -->
<div id="loginScreen">
  <div class="login">
    <div class="login-mark"><span class="logo" aria-hidden="true"><i class="logo-fd"></i></span>FD Finance</div>
    <div class="login-emoji emo" aria-hidden="true">💸📈💍🏦📊</div>
    <p class="login-line">Your spending, trips, investments and gold, all in one place.</p>
    <form class="login-card" id="loginForm">
      <div class="field"><label for="loginEmail">Email</label>
        <input class="input" type="email" id="loginEmail" autocomplete="email" required></div>
      <div class="field"><label for="loginPassword">Password</label>
        <input class="input" type="password" id="loginPassword" autocomplete="current-password" required></div>
      <button class="btn btn-primary block" id="btnLogin" type="submit">Sign in</button>
      <div class="login-err" id="loginError" hidden></div>
      <div class="login-note" id="loginNote" hidden></div>
      <button class="login-link" id="btnForgot" type="button">Forgot password?</button>
    </form>
  </div>
</div>

<!-- ═════════════ APP ═════════════ -->
<div id="app">
  <header class="topbar" id="topbar">
    <div class="wordmark"><span class="logo" aria-hidden="true"><i class="logo-fd"></i></span>FD Finance</div>
    <div class="top-actions">
      <button class="round-btn aur-cmd-btn" id="btnCmdTop" aria-label="Search and jump"><span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg></span></button>
      <button class="round-btn" id="btnRefreshTop" aria-label="Refresh prices"><span class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5A8 8 0 1 0 17.7 17"/><path d="M20 5v6.5h-6.5"/></svg></span></button>
      <button class="round-btn emo" id="btnThemeTop" aria-label="Switch light or dark mode"></button>
      <button class="round-btn avatar" id="btnAccount" aria-label="Account"></button>
    </div>
  </header>

  <aside class="rail" aria-label="Main">
    <div class="wordmark"><span class="logo" aria-hidden="true"><i class="logo-fd"></i></span>FD Finance</div>
    <button class="btn btn-primary rail-add" id="railAdd"><span class="plus" aria-hidden="true">+</span> <span id="railAddLabel">Add expense</span></button>
    <nav class="rail-nav" id="railNav"></nav>
    <div class="rail-foot">
      <button class="aur-cmd-rail aur-cmd-btn" id="btnCmdRail" aria-label="Search and jump"><span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg></span>Search<kbd class="aur-kbd">Ctrl K</kbd></button>
      <button type="button" class="rail-user" id="railUser" title="Your account: password and settings"></button>
      <div class="rail-row">
        <button class="btn btn-ghost sm" id="btnThemeRail"></button>
        <button class="btn btn-ghost sm" id="btnSignOutRail">Sign out</button>
      </div>
    </div>
  </aside>

  <main>
    <section class="view" id="view-home"></section>
    <section class="view" id="view-expenses" hidden></section>
    <section class="view" id="view-invest" hidden></section>
    <section class="view" id="view-gold" hidden></section>
    <section class="view" id="view-networth" hidden></section>
    <section class="view" id="view-analysis" hidden></section>
    <section class="view" id="view-calendar" hidden></section>
    <section class="view" id="view-missions" hidden></section>
    <section class="view" id="view-pass" hidden></section>
    <section class="view" id="view-trips" hidden></section>
  </main>

  <nav class="dock" id="dock" aria-label="Main"></nav>
</div>

<div class="toast" id="toast" role="status" aria-live="polite"></div>
<div class="tip" id="tip" role="tooltip"></div>
`);

/* ask for all parts at the same time instead of one after another. Only for speed: a part missing here still loads */
[
  'core/config.js',
  'core/state.js',
  'core/dom.js',
  'core/format.js',
  'core/dates.js',
  'core/storage.js',
  'core/rates.js',
  'ui/theme.js',
  'ui/mint.js',
  'ui/gear.js',
  'ui/toast.js',
  'ui/sheet.js',
  'ui/charts.js',
  'ui/components.js',
  'core/auth.js',
  'core/nav.js',
  'core/data.js',
  'core/calc.js',
  'pages/expenses.js',
  'pages/investments.js',
  'pages/gold.js',
  'pages/net-worth.js',
  'pages/home.js',
  'analysis/range.js',
  'features/layers.js',
  'features/runway.js',
  'analysis/filters.js',
  'pages/analysis.js',
  'analysis/spending.js',
  'features/daily-limit.js',
  'analysis/income.js',
  'analysis/visuals.js',
  'analysis/accounts.js',
  'ask/context.js',
  'ask/chat.js',
  'ui/welcome.js',
  'pages/missions.js',
  'pages/calendar.js',
  'pages/pass.js',
  'pages/trips.js',
  'features/pdf.js',
  'features/entry-sheet.js',
  'features/accounts.js',
  'features/markets.js',
  'features/transfers.js',
  'app.js',
].forEach(f => {
  const l = document.createElement('link');
  l.rel = 'modulepreload'; l.href = 'js/' + f;
  document.head.appendChild(l);
});

/* if a file is missing (for example, not uploaded), say so instead of showing an empty page */
addEventListener('error', e => { if (e.target?.id === 'appMain') partMissing(); }, true);
function partMissing() {
  if (document.getElementById('partMissing')) return;
  const box = document.createElement('div');
  box.id = 'partMissing'; box.setAttribute('role', 'alert');
  box.style.cssText = 'position:fixed;inset:0;z-index:99;display:grid;place-content:center;gap:14px;padding:24px;text-align:center;background:#F4F6FA;color:#0E1726;font:500 16px/1.5 system-ui,sans-serif';
  const p = document.createElement('p'); p.style.margin = '0';
  p.textContent = 'A part of FD Finance did not load. Check your internet and try again. If you just updated the app, make sure every file was uploaded.';
  const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Try again'; b.className = 'btn btn-primary';
  b.addEventListener('click', () => location.reload());
  box.append(p, b); document.body.appendChild(box);
}

/* lets phones and computers install FD Finance as an app */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
