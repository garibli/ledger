# FD Finance

A personal finance app. No build step: GitHub Pages serves these files as they are.

| Where | What |
| --- | --- |
| `*.html` | One small file per page. They share the same frame and only differ in name and title. |
| `css/` | Styles by topic. `mint.css` holds the Mint style. The order in the html files matters. |
| `js/app.js` | The start of the app. |
| `js/shell.js` | The frame every page shares: sign in, menu, top bar. |
| `js/core/` | Sign in, data, rates, totals, dates, moving between pages. |
| `js/pages/` | One file per page. |
| `js/analysis/` | The parts of the Analysis page. |
| `js/features/` | Add sheet, accounts, cash in and out, daily limit, Runway, PDF, live prices. |
| `js/ui/` | Buttons, charts, sheets, messages, themes. |
| `js/ask/` | Ask FD. |
| `sw.js` | Keeps a copy for offline use. |
| `supabase/` | SQL to run by hand in the Supabase SQL Editor. |

New file? Add its name to the lists in `js/shell.js` and `sw.js`.
