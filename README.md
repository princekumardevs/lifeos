# LifeOS 2027 · Windows setup

LifeOS is a private, single-owner task planner. Create, edit, complete and reopen tasks in India time (Asia/Kolkata). Use sample data until you have tested real authentication and recovery.

### Planner behavior

- **Today** includes plans for today, missed plans and unfinished tasks due today or earlier. **Inbox** includes unfinished work with no planned date. **All** shows all unfinished work and lets you page through completed history.
- A missed plan keeps its original date. An overdue deadline is marked separately. Deadlines sort by date and actual deadline time, ahead of undated work. A deadline without a time sorts after timed deadlines on the same day and becomes overdue at the next IST midnight. The clock updates every 15 seconds while visible and on resume.
- Cloud reads page through unfinished tasks by immutable ID, checking the remaining count even when the database returns short pages. Completed work loads separately, up to 30 records at a time, newest update first with ID as the tie-breaker. Today and Inbox show relevant recent completions. Use **All → Load older completed tasks** for earlier history. Refreshing or saving returns history to the first page.
- The planner refreshes on open and on returning to the tab, coalescing rapid focus events. **Refresh** requests the latest data manually. **Last sync** records the last full successful read or save. A failed initial load offers a retry; a failed refresh keeps the previous list with a warning. A newer read or save supersedes an older read.
- Save retries with unchanged input reuse a request ID while the editor remains open. Each write checks the stored version. If another edit wins, copy any unsaved changes before cancelling and reopening the latest task. Drafts do not survive a full browser reload or loss of authorization.

### Limitations

No automatic reminders, continuous cross-device sync, offline cloud writes, Gmail integration or FitTrack access. Separate database reads do not form a single transaction across devices; refresh to pick up concurrent changes. The full active list is held in memory and returned in one API response, so very large active collections remain subject to hosting response limits. Private request receipts currently retain prior task payloads indefinitely.

## 1 · Run locally first

Install Node 24 LTS and Git for Windows. Extract the ZIP. Open the folder containing package.json in VS Code. Choose Terminal → New Terminal → Command Prompt. Run these separately.

    node -v
    git --version
    npm ci
    npm run dev

Open http://localhost:3000. Use port 3000 consistently. If 3000 is busy, close the other dev server first. With no cloud credentials this starts a browser-only IndexedDB preview. Add a task, give it separate preparation and deadline dates, edit the plan, check the deadline, complete and refresh. Stop with Ctrl+C. Preview data does not migrate to the cloud. A production build without credentials deliberately shows setup incomplete.

    npm test
    npm run lint
    npm run typecheck
    npm run build

`npm test` runs synthetic Node tests, a mocked Supabase transport and the original migration against in-memory PGlite. No hosted database is required. Run the browser tests with other Next dev servers for this project stopped:

    npx playwright install chromium
    npm run e2e

Playwright starts a fresh preview at `http://127.0.0.1:3127`, overrides the cloud settings with empty credentials and a loopback URL, and checks the task API is unavailable before testing IndexedDB. Set `CHROMIUM_PATH` to a compatible local executable if needed. CI uses Node 24, `npm ci`, type checking, lint, tests, a production build without credentials and local browser tests.

Ordinary `npm run dev` uses the cloud when all four settings are present. Use a separate development Supabase project and synthetic data for cloud checks. Avoid pointing development or tests at production. Existing preview stores upgrade locally on first open; close older tabs if the browser blocks the upgrade.

## 2 · Keep a private Git history

At https://github.com/new create a private repository called lifeos-2027. Leave the README, license and gitignore boxes empty. Back in the project folder run

    git init -b main
    git add .
    git status --short

Verify .env.example is included and .env.local, node_modules and .next are absent. Never commit secrets. Use your own GitHub username below if different.

    git commit -m "Set up LifeOS planner"
    git remote add origin https://github.com/princekumardevs/lifeos-2027.git
    git push -u origin main

If Git asks for an identity set git config user.name "Your Name" and git config user.email "Your GitHub email" inside this repository. Finish GitHub sign-in via Git Credential Manager.

## 3 · Supabase

Create a fresh project at https://supabase.com/dashboard. Select a nearby available region, choose Free if eligible and save the database password in a password manager. Do not use FitTrack's database. In SQL Editor run the full contents of supabase/migrations/202612220001_tasks.sql once, on the new project only. Confirm public.tasks exists. The owner table is deliberately outside public.

In the project Connect dialog or API settings copy the Project URL and publishable key (sb_publishable_...). Never use the service role key or secret key. In the project root run

    copy .env.example .env.local

Edit .env.local in VS Code, replacing the placeholders below.

    APP_ORIGIN=http://localhost:3000
    OWNER_EMAIL=your-google-address@example.com
    SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
    SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY

Use your exact verified Google email and no trailing slash on APP_ORIGIN. Do not put your database password or Google client secret here. Use localhost consistently for the app in this phase.

## 4 · Google sign-in

1. Open Supabase Authentication → Providers → Google. Copy the callback URL shown there, normally https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback.
2. At https://console.cloud.google.com/ create a project. In Google Auth Platform complete Branding and Audience. For a personal Gmail account choose External and Testing, then add your own address as a test user. Use basic identity only (openid, email and profile).
3. In Clients create an OAuth client of type Web application. Under Authorized redirect URIs paste the Supabase callback from step 1. Copy the Google client ID and client secret into the Supabase Google provider settings, enable Google and save. Disable unused sign-in methods such as email/password in this new project.
4. Under Supabase Authentication → URL Configuration, set Site URL to http://localhost:3000 and add http://localhost:3000/auth/callback as an allowed redirect. This is different from the Google redirect in step 3.
5. Restart npm run dev. Open http://localhost:3000 and click Continue with Google. The first attempt returns to sign-in because no owner is registered. This is expected. In Supabase Authentication → Users find the exact verified Google account and copy its user UUID. If it is missing, check OAuth callback and test user configuration before continuing.
6. In Supabase SQL Editor run the statement below once with your real UUID. Never authorize a stranger or use an email in place of the UUID.

    insert into life_private.owner (uid) values ('PASTE-YOUR-USER-UUID-HERE');

7. Sign in again. Create one synthetic task, refresh and verify a row in public.tasks. Try another browser with the same account. A different user must have no task access. The app checks both verified Google email and the database owner UUID. This does not prevent creation of other identity records if provider admission is broadened. Keep the OAuth testing audience limited.

Server routes verify the session with Supabase on each task request and persist refreshed cookies when needed. Cookies are HTTP-only, SameSite=Lax and Secure on HTTPS origins. Task and authentication responses use private, no-store headers. The task API returns 401 for a missing or expired session, 403 for denied access or an origin mismatch, 409 for a conflicting edit, 500 for internal failures and 503 for unavailable services or incomplete configuration. A genuine access denial clears the private workspace. Retry after recovery, or sign in again.

## 5 · Vercel

Import your private repository at https://vercel.com/new. Choose Next.js, Node 24 and the repository root. Leave the build command at the default. Deploy once without secrets to obtain a stable production domain. The setup-incomplete page is expected.

- In Supabase URL Configuration set Site URL to your production origin and add https://YOUR-DOMAIN/auth/callback to allowed redirects. Keep the localhost redirect for development. The Google client continues to redirect to Supabase.
- In Vercel project settings add the same four environment variables to Production only. Change APP_ORIGIN to https://YOUR-DOMAIN with no trailing slash. Keep the local file unchanged.
- Redeploy. Open your exact production origin on Android and Windows. Sign in, edit a mock task on one, refresh on the other and confirm the change. Verify sign-out and direct unauthenticated /api/tasks access (401). Never depend on this build for deadline alerts.
- If login loops check the owner UUID, verified email, enabled provider, exact domain and both callback URLs. If a save returns 403 verify APP_ORIGIN exactly matches the browser origin. Restart or redeploy after changing environment variables.

## 6 · Backup and recovery

1. Check the backup and retention options for your Supabase plan. Follow https://supabase.com/docs/guides/platform/backups. Keep independent encrypted dumps outside the repository and the project, especially before schema changes. Include the private owner and receipt tables, task records, functions, grants, policies and migration history. Document separately how the authentication identity will be restored.
2. Test recovery in an isolated project with a verified owner. Preserve the original authentication UUID where possible. If it changes, plan a consistent transactional remapping of `life_private.owner.uid`, `public.tasks.owner_id` and `life_private.receipts.owner_id`. Updating the owner registration alone leaves existing tasks inaccessible.
3. Compare record counts, IDs, versions, deadlines and completion timestamps. Check owner access, non-owner denial, a synthetic edit and replay behavior before accepting the restore. Keep a record of the test date and outcome.

Production backups and restoration have **not** been verified by these automated tests. Browser preview data is disposable. Never rerun the initial migration to reset a populated project. Phase 0.2 requires no SQL migration.
