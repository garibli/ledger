/* Start here: loads every part and opens the app. */
import { db } from './core/config.js';
import { user } from './core/state.js';
import './core/dom.js';
import './core/format.js';
import './core/dates.js';
import './core/storage.js';
import './core/rates.js';
import { paintThemeButtons } from './ui/theme.js';
import './ui/mint.js';
import './ui/toast.js';
import './ui/sheet.js';
import './ui/charts.js';
import './ui/components.js';
import { afterWelcome, enterApp, leaveApp, openPasswordSheet } from './core/auth.js';
import './core/nav.js';
import './core/data.js';
import './core/calc.js';
import './pages/expenses.js';
import './pages/investments.js';
import './pages/gold.js';
import './pages/net-worth.js';
import './pages/home.js';
import './analysis/range.js';
import './features/layers.js';
import './features/runway.js';
import './analysis/filters.js';
import './pages/analysis.js';
import './analysis/spending.js';
import './features/daily-limit.js';
import './analysis/income.js';
import './analysis/visuals.js';
import './analysis/accounts.js';
import './ask/context.js';
import './ask/chat.js';
import './ui/welcome.js';
import './pages/missions.js';
import './pages/calendar.js';
import './pages/pass.js';
import './pages/trips.js';
import './features/pdf.js';
import './features/entry-sheet.js';
import './features/accounts.js';
import './features/markets.js';
import './features/transfers.js';

/* ══════════════════════════ boot ══════════════════════════ */
paintThemeButtonsSafe();
function paintThemeButtonsSafe() { try { paintThemeButtons(); } catch { /* buttons not ready */ } }
async function start() {
  const { data: { session } } = await db.auth.getSession();
  if (session) enterApp(session.user);
  document.body.classList.remove('booting');
  db.auth.onAuthStateChange((evt, s) => {
    if (s && (!user || user.id !== s.user.id)) enterApp(s.user);
    else if (!s) leaveApp();
    if (evt === 'PASSWORD_RECOVERY' && s) afterWelcome(() => setTimeout(() => openPasswordSheet(true), 200));
  });
}
start();
