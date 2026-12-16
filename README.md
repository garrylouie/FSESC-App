# FSESC Operations & Finance (Supabase edition)

FIVESTAR Solutions & Equipment Services Corporation: daily operations and finance monitoring.
This is the App2027 Google Apps Script app, rebuilt on **Supabase (Postgres + Auth + Edge Functions)** and **GitHub Pages**.
The business rules are unchanged: they are the tested App2027 server code, now running on a Postgres data layer.

## How it fits together

| Part | Where | What it does |
|---|---|---|
| `index.html` | GitHub Pages | The app screens (same as App2027). Login with email + password (Supabase Auth). |
| `supabase/functions/fsesc-api` | Supabase Edge Function | The only door to the data. Checks the login and role, then runs the rule engine in one locked transaction. |
| `api/gas_engine.js` | loaded by the function (pinned commit) | App2027 rules (expenses, production, gaps, maintenance, billing, loans, advances, attendance, incentives, statements, dashboards). Generated from the `.gs` files. |
| `api/core.js` | loaded by the function | Request handling: auth, load tables, run, write changes, audit trail, user management. |
| `supabase/migrations` | Supabase | Schema (29 tables), daily gap job (08:05 Manila). The seed (rates, master lists) is private and not in this repo. |

## Security model
- The browser holds only the **publishable** key. Every table has **RLS on with no policies**, so nothing can be read or written directly from a browser.
- All access goes through `fsesc-api`, which verifies the Supabase session and the user's FSESC role on **every** call (Owner, Board, Clerk, Mechanic, Operator), as in App2027.
- Every change is written to `audit_log` (old → new). Rows are never deleted; voids keep the reason and who did it.
- One request = one database transaction under an advisory lock: a failed save leaves nothing half-written.
- This repo holds **code only**: no rates, names, amounts or other business data.

## Data rules (Owner decisions, 16 Dec 2026)
- No go-live date: entries of any date are allowed. Test mode is off, so every entry is official.
- 2026 imported data (`source = 2026-import`) is official and can be edited or voided like any entry.
- **Delete:** Owner or Board can permanently delete a record after it has been voided (voiding checks linked records).
  A full copy of the deleted row is written to `audit_log`.

## Updating the code
1. Edit the `.gs` sources, run `node build_engine.cjs` (build kit in the owner's FSESC folder) and the tests (`t_flows.mjs`, `t_ui.mjs`).
2. Copy `out/*.js` to `api/`, commit, then redeploy `fsesc-api` with the new commit hash in `index.ts`.
