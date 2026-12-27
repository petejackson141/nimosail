# NimoSail database (Supabase)

**`00-full-database-setup.sql`** is the master file. It builds the whole database
from nothing, in the right order: tables, security rules, helper functions, the
sign-up trigger, photo storage and live updates.

- **Moving to a new Supabase project** (e.g. Tokyo → Frankfurt): run this file
  in the new project's SQL Editor, then follow the "by hand" steps at the top of it.
  (The old Tokyo project, `opejqowgcjltanvgxmxn`, was deleted on 2 December 2026;
  the live project is Frankfurt, `lccwbkarqjohunofsghd`.)
- **Every time the database changes**, update this file too, so it always
  matches the real database.
- **Every new table needs a GRANT line** (section 1b of the master file) as well
  as RLS + policies. Since Supabase's change on 30 October 2026, a table without
  a grant gives the app "permission denied".

Last checked against the live Frankfurt database: **4 November 2026** — all tables,
columns, grants, policies, functions, triggers, realtime and the photo bucket matched.

## The other files here

One-off fixes for the live database. All have been run (the last four checked on Frankfurt, 4 November 2026; push-notifications.sql on 5 November, when push was tested).
Their changes are already included in the master file, so they never need running again.
They're kept as a record of what was changed and why.

| File | What it did |
|---|---|
| `fix-profiles-privacy.sql` | Stopped anyone reading everyone's full profile (phone, email…) |
| `harden-functions.sql` | Tightened `are_friends` and the sign-up function |
| `fix-advisor-warnings.sql` | Cleared the Security Advisor warnings, added indexes |
| `profile-photos.sql` | Lets friends see profile and cover photos in photo storage (20 October 2026) |
| `sail-shares.sql` | "Send to a friend's app": the `sail_shares` table, its rules, and letting the friend copy that sail's photos (30 October 2026) — run on Frankfurt (checked 4 November 2026) |
| `advisor-tidy-up.sql` | Performance Advisor tidy-up: rules rewritten with (select auth.uid()), one read rule per table, feedback index. Who can see what is unchanged (2 November 2026) — run on Frankfurt (checked 4 November 2026) |
| `error-reports.sql` | Crash / error reporting: the `error_reports` table the app writes problems to, kept 90 days (2 November 2026) — run on Frankfurt (checked 4 November 2026). The three crash kinds (`crash`, `freeze`, `killed`) were added on Frankfurt on 26 December 2026 |
| `find-by-email.sql` | Friends search by full email address: the `find_sailor_by_email` function (2 November 2026) — run on Frankfurt (checked 4 November 2026) |
| `email-alerts.sql` | Email alerts: new Contact us feedback emailed straight away, daily error summary at 06:00 UTC, through the `notify-email` Edge Function and Resend (4 November 2026) — run on Frankfurt (4 November 2026) |
| `push-notifications.sql` | Push notifications: the `push_tokens` table, `register_push_token` / `unregister_push_token`, and triggers on `sail_shares` and `friendships` that call the `send-push` Edge Function (5 November 2026) — run on Frankfurt (push tested 5 November 2026; iPhone web push needed no database change, 7 November; phone language added 27 December, so notifications come in English or Hebrew) |
| `keep-alive.sql` | The one-row `keep_alive` table the GitHub keep-alive job reads twice a week, so the free-plan project is never paused for inactivity. The only table signed-out "anon" may read (no user data in it) (6 November 2026) — run on Frankfurt (confirmed 6 November 2026: the keep-alive job's first green run read the `keep_alive` row) |
| `block-and-report.sql` | Block and report (Google Play's user-generated content rules): the `blocks` table, `block_user()`, `is_blocked()` / `has_blocked_me()`, no friend requests or sent sails between blocked people, a blocker hidden from the blocked person's search, and the `report` topic on feedback, so reports email Pete like Contact us (18 November 2026) — **run this on Frankfurt before releasing 18.11.2026.0620** |
| `remove-unused-public-and-old-columns.sql` | Removed what the app never used: the "public" sail visibility (only Only me and Friends remain) and the old `profiles.avatar_url` / `profiles.boat_name` columns. Checked first: no public sails, both columns empty, nothing depending on them (22 November 2026) |
| `usage-stats.sql` | Usage stats: the locked `private.usage_snapshots` table (one row of totals a night, no names), `private.usage_alerts`, the `usage-snapshot` nightly job (01:00 UTC) and the limit warnings at 70% and 90% (27 December 2026) — run on Frankfurt (27 December 2026). **The nightly job is switched off until the new privacy policy is live (planned 1 January 2027); the line that switches it on is at the top of the file**. Also `usage_history_for_backup()`, which gives the weekly backup the saved totals (secret key only) |

## Keep-alive job

`.github/workflows/supabase-keep-alive.yml` runs on GitHub every Monday and Thursday
(06:17 UTC) and reads `keep_alive`. It needs two GitHub repository secrets:
`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the same as in `docs/js/auth.js`).
GitHub only runs it from `main`. If it fails, GitHub emails you. Test it from the
Actions tab → Supabase keep-alive → Run workflow.
**After a project move, update both secrets to the new project.**

## Expected Security Advisor warnings (all fine)

- `accept_friend_request`, `delete_my_account`, `find_sailor_by_email`: signed-in
  users must be able to call these (the Accept, Delete account and Friends search).
- Leaked password protection: Supabase Pro plan only.

## Edge Functions

The code for Supabase Edge Functions lives in `functions/`. They are deployed by
pasting the file into Supabase → Edge Functions (no command line needed).

| Function | What it does | Settings |
|---|---|---|
| `notify-email` | Emails sailapp141@gmail.com: each new Contact us message (with screenshot), and the daily error summary, with crashes first and counted in the subject (26 December 2026), and a warning when a free limit passes 70% or 90% (27 December 2026). Only the database calls it (`email-alerts.sql`, `usage-stats.sql`). | "Verify JWT" **off**. Secrets: `RESEND_API_KEY` (Resend, in Bitwarden), `NOTIFY_SECRET` (shown by `email-alerts.sql`) |
| `send-push` | Sends push notifications: a friend sent you a sail, a friend request, a request accepted. Android app through Firebase (project nimosail); iPhone / browser version through web push (7 November 2026). Only the database calls it to send (`push-notifications.sql`); a plain GET just returns the public web push key for the app. | "Verify JWT" **off**. Secrets: `FIREBASE_SERVICE_ACCOUNT` (whole firebase-service-account.json), `NOTIFY_SECRET` (shared with notify-email), `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` (made with `npx web-push generate-vapid-keys`; private key also in Bitwarden) |
