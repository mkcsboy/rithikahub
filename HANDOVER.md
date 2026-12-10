# RithikaHub: handover notes for Claude

Read this first. It says what the project is, how the owner works with Claude, what is done and what is open.
Last updated: 10 December 2026.

## The person and how to work with them
- The owner of the shops builds this app with Claude. Their English is limited: write short, plain sentences.
  Avoid jargon; explain a choice in one line.
- **Claude does not commit or deploy.** The owner runs these. At the end of a change, give the commands:
  ```
  git add -A src supabase design tests worker wrangler.jsonc
  git commit -m "<what changed>"
  npm run deploy
  ```
- **Free plans only.** Never add anything that costs money (Cloudflare Workers Free, Supabase Free, R2 free 10 GB).
- Ask before deleting data, money actions and security changes. Never delete audit or history rows
  (`service_change_log`, `ticket_events`, `attendance_corrections`, `file_views`, ...).
- Never set, type or repeat anyone's password. The owner creates logins themselves (Supabase dashboard, or the
  app's Staff page).
- Follow `CLAUDE.md`: state assumptions, keep it simple, change only what is asked, verify.
- After a change: `npm test`, `npm run typecheck`, `npx next build`. Database changes go in a new file in
  `supabase/migrations/` **and** are applied to the live database (Supabase connector, `apply_migration`).

## What the app is
Business app for the owner's government-service and xerox centres in Chennai (4 shops).
Goal: no customer file is forgotten and no rupee goes missing. Full requirements: `REQUIREMENTS.md`.
User guide (PDF, now out of date): `RithikaHub-User-Guide.pdf` (not committed; the owner said to update it later).

- Live: https://rithikahub.rithikahub.workers.dev
- Code: https://github.com/mkcsboy/rithikahub (branch `main`)
- Stack: Next.js 16 App Router (read `node_modules/next/dist/docs/` before Next.js code; see `AGENTS.md`),
  Supabase (project id `zrjhcysxjyuvgwdyqfsy`, region Asia), Cloudflare Workers via OpenNext, R2 bucket
  `rithikahub-docs-asia` (binding `DOCUMENTS`).
- Secrets: `.env.local` and `.env.development.local` (not in git). `SUPABASE_SECRET_KEY` is set in Cloudflare.

## Shops (branches)
| Shop | Code | Phone |
|---|---|---|
| Pattur | PTR | 9514474999 |
| Paraniputhur | PPR | 8148881917 |
| Kovur | KVR | 8248383338 |
| Madhanandhapuram (was Mugalivakkam) | MDP | 7305758588 |

Each has its map point and a 100 m check-in distance.

## People and roles
- **Owner**: everything. Now: Sakthivel (sakthi@rithikahub.com) and Lavanya (lavanya@rithikahub.com).
- **Branch manager**: one login per shop, the shop's "portal", logged in all day on the shop computer.
  Managers do NOT mark attendance, apply for leave or get a salary in the app, and are not on attendance lists.
- **Staff**: the workers. Check in and out, apply for leave, have salary records.
- Roles are set in the app (Staff page), not in Supabase. All test data and test logins were deleted on 10 Dec 2026.

## How the code works
- `src/app/(app)/...` pages; `requireUser()` (`src/lib/session.ts`) gives `{ db, me }`; actions end with
  `done(path, error)` (`src/lib/form.ts`). All words on screen are in `src/lib/messages.ts`.
- Security lives in the database: row-level security plus `security definer` functions that check the role
  inside. Supabase warns about these functions; that is expected.
- Money is in paise (bigint). Income per day-book entry: sale = amount − cost; money transfer = round(charge / 3);
  AEPS cash and QR cash = charge; others 0. Owner net = revenue − owner expenses (shop expenses do not reduce it).
- Tests: `tests/permissions.test.mjs` runs every migration in PGlite and checks the role rules (42 tests).
- Desktop layout: fixed menu and top bar; lists scroll inside (see the last `@media (min-width: 1001px)` blocks in
  `src/app/globals.css`). The side menu can shrink to icons (cookie `side`).

## Main features (all built)
Tickets (customer files, payments, documents, status), Day book (entries per shop), Closing (count cash, expected
vs counted, wallets start/end balance), Attendance, Leave, Holidays, Services and prices, Staff, Branches,
Owner dashboard and expenses, charts.

**Attendance:** each shop's manager opens Attendance → shop screen on the shop computer. It shows a QR code that
changes every minute and works only while that screen is open (closed screen = stops at once or within 2 minutes).
Staff scan it with their own phone; the database checks the code, distance (100 m) and that it is their registered phone.

**Nightly jobs** (`worker/`, times in `wrangler.jsonc`, Cloudflare cron):
- 2:00 am India: backup of all tables to R2 `backups/YYYY-MM-DD.json` (30 days kept) — `worker/backup.mjs`;
  delete customer document copies older than 45 days — `worker/purge.mjs`.
- 10:30 pm and 11:00 pm India: daily WhatsApp report to the owners — `worker/report.mjs`. Sent at 10:30 if every
  shop has closed the day, else at 11 pm naming the open shops. Once a day (`daily_reports` table).
  Uses CallMeBot (free). Each owner saves their key on the Change password page (`owner_alerts` table).
- Local copy any time: `npm run backup` (to `backups/` on this computer).

## Open items (as of 10 Dec 2026)
1. **CallMeBot key**: the owner sent the message and got no key; waiting 24 hours. If it still fails, offer a
   **Telegram bot** instead (free, official) with the same report and times.
2. **Check the first nightly backup** exists in R2 (`npx wrangler r2 object get` / list `backups/`).
3. **User guide PDF** needs updating (WhatsApp report, shop screen Close button, managers without attendance);
   it was built from `guide.html` with Chrome headless print-to-PDF. Owner said later.
4. **Wallets, later maybe** (owner said not now): a screen with every wallet's balance, a mismatch check of
   expected vs typed end balance, wallet balances in the WhatsApp report.
5. Not yet checked on screen with real logins: manager pages, owner's staff page, Day book on a small laptop.
