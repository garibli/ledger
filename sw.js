// FD Finance service worker: makes the app open fast and lets Android install it.
// Your money data is never stored here. It always comes live from Supabase.
const VERSION = 'fdfinance-v4'; // new name means phones start with a clean copy
const SHELL = ['./', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/fd-mark.png'];
/* saved for opening the app offline */
const PARTS = [
  './index.html',
  './expenses.html',
  './analysis.html',
  './trips.html',
  './investments.html',
  './gold.html',
  './net-worth.html',
  './calendar.html',
  './missions.html',
  './pass.html',
  './css/colours.css',
  './css/base.css',
  './css/layout.css',
  './css/pages.css',
  './css/missions.css',
  './css/trips.css',
  './css/analysis.css',
  './css/home.css',
  './css/analysis-charts.css',
  './css/mint.css',
  './css/ask-fd.css',
  './css/runway.css',
  './css/calendar.css',
  './css/pass.css',
  './css/pickers.css',
  './css/welcome.css',
  './css/gear.css',
  './js/start.js',
  './js/shell.js',
  './js/core/config.js',
  './js/core/state.js',
  './js/core/dom.js',
  './js/core/format.js',
  './js/core/dates.js',
  './js/core/storage.js',
  './js/core/rates.js',
  './js/ui/theme.js',
  './js/ui/mint.js',
  './js/ui/gear.js',
  './js/ui/toast.js',
  './js/ui/sheet.js',
  './js/ui/charts.js',
  './js/ui/components.js',
  './js/core/auth.js',
  './js/core/nav.js',
  './js/core/data.js',
  './js/core/calc.js',
  './js/pages/expenses.js',
  './js/pages/investments.js',
  './js/pages/gold.js',
  './js/pages/net-worth.js',
  './js/pages/home.js',
  './js/analysis/range.js',
  './js/features/layers.js',
  './js/features/runway.js',
  './js/analysis/filters.js',
  './js/pages/analysis.js',
  './js/analysis/spending.js',
  './js/features/daily-limit.js',
  './js/analysis/income.js',
  './js/analysis/visuals.js',
  './js/analysis/accounts.js',
  './js/ask/context.js',
  './js/ask/chat.js',
  './js/ui/welcome.js',
  './js/pages/missions.js',
  './js/pages/calendar.js',
  './js/pages/pass.js',
  './js/pages/trips.js',
  './js/features/pdf.js',
  './js/features/entry-sheet.js',
  './js/features/accounts.js',
  './js/features/markets.js',
  './js/features/transfers.js',
  './js/app.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll([...SHELL, ...PARTS].map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Pinned libraries and fonts never change, so the saved copy is fine.
  if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // Everything else from other sites (Supabase, prices) goes straight to the network.
  if (url.origin !== self.location.origin) return;

  // The app itself: always ask the server if there is a newer version ('no-cache' means check first, not download again),
  // so all files are from the same update. The saved copy is only for offline.
  e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
