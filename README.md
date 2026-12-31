# LifeOS 2027

[Repository](https://github.com/princekumardevs/lifeos) · [Production](https://lifeos-beta-azure.vercel.app) · [Roadmap](docs/ROADMAP.md)

LifeOS is a private web app for one owner, designed for an Android phone and Windows laptop. The owner reports deployment through Phase 6.1 at `75bba2e` and 19/19 independent SQL checks passing. Phase 7B reminders are live with owner-confirmed scheduling, heartbeat and test delivery. [Device and reliability checks](docs/TESTING.md#phase-7b-verification) remain open. Phase 9B adds a local, read-only FitTrack Health view; hosted Phase 9B acceptance remains pending. The 2027 milestone does not limit which years the planner supports.

**Stack:** Next.js App Router, React, strict TypeScript, Tailwind CSS, Zod, Supabase Auth and PostgreSQL with row-level security (RLS). IndexedDB powers a development preview. GitHub Actions runs checks; Vercel hosts the app.

## Using the planner

**Midnight Iris (local).** On phones, the dock offers **Today · Tasks · Add task (+) · Habits · More**. Tasks opens All tasks with Inbox and Upcoming tabs. More includes both shortcuts, personal modules, Refresh, theme and the available account actions. On larger screens use the labelled rail or sidebar and **Owner account**. In Today, expand **Completed today** to reopen a task. In Journal, expand **Search and filters** to find entries or view the archive.

**Phase 9 · Health (local, read-only FitTrack).** Choose **Health** in More or the sidebar. It shows connection state, today's scheduled workout and recorded state, the active Hybrid block, completed sessions and unique training days this week, the latest recorded weight and date, and today's steps, sleep, logged calories and protein with explicit calorie confirmation. Missing values stay “Not recorded” and zero stays zero. **Open FitTrack** links to the validated configured HTTPS origin without credentials. [Pinned v1 contract](https://github.com/princekumardevs/fitness-app/blob/f2fb9c18402b88096ec2b726dc948691295890cb/docs/LIFEOS_INTEGRATION.md). Today includes a compact Health summary; FitTrack cold starts or failures cannot block tasks, habits, goals or other modules.

- **Server configuration:** set both `FITTRACK_API_URL` (trusted HTTPS origin without credentials, path, query or fragment) and `FITTRACK_INTEGRATION_TOKEN` (the dedicated 64-hex credential) in the server environment. Missing or malformed settings show **Not configured**. Local preview never contacts FitTrack and shows disconnected state.
- **Privacy and recovery:** Health displays private values in the authorized page only. They are not saved in browser storage, caches, URLs, database tables or logs, and are cleared on sign-out, authorization loss, source failure or IST day mismatch. Browser requests carry no URL and no body; the server calls FitTrack through a fixed path with a bounded timeout, size limit and no redirects. Upstream 401 shows an unavailable state and does not sign out LifeOS. Use **Refresh Health** or **Retry Health** after fixing the source; sustained 429 responses honor bounded retry guidance and are not polled. FitTrack exposes a current-day snapshot only: this phase adds no history, trends, habit/task completion, goal updates, recommendations or analytics.

**Phase 8 · Career (local, pending [upgrade and hosted checks](docs/DATABASE.md#phase-8-upgrade-order)).** Choose Career in More or the sidebar. Add one application per role or cycle. Edit the stage freely; expand Application details & stage history to review changes. Search Applications or Archived, browse Pipeline by stage, compare recorded terms under Offers and review requirements under Onboarding. Archive and restore keep history.

- Add activities for rounds, registration, acceptance and joining. Leave uncertain dates tentative. Only **Confirmed** activities with a date and open checklist items with a confirmed due date appear in Upcoming. Today shows up to three from today onward. Use IST; blank time means date only. Amend the existing activity and update its source to preserve lineage.
- A task link is optional. Choose an open task with no deadline or the same deadline, or enter a title to create an Inbox task. Career then controls that task’s deadline. Unlinking, archiving or moving away from Confirmed clears it; a separate plan and completion state stay intact. Existing reminder preferences apply in cloud mode. Completing the task does not close the activity.
- Record written offers, LOIs and terms separately. Leave unknown amounts blank and use the notes for pay periods. Use references only. Never enter identity numbers, bank details, passwords, documents or links containing secrets.

- **More or Owner account → Reminders** (cloud). Register each browser deliberately, send a test, check the scheduler and delivery history, then enable and save your preferred categories, IST times and quiet hours. Scheduled reminders default to off. Browser permission alone does not enable them. Keep a separate alarm for critical deadlines.
- **Phase 7B operations:** Vercel hosts Next.js, Supabase PostgreSQL stores reminder state and a single Cloudflare Cron Trigger invokes Supabase Edge every minute for VAPID Web Push. Follow the [setup, monitoring and recovery guide](docs/REMINDERS.md). Registration requires the public VAPID key and a production-mode service worker.
- **Goals → Add goal.** Choose a numeric target or equally weighted milestones. Enter a category or use a suggestion. Choose custom dates or fill a week, month, quarter or year around the start. Lower display orders come first. After an observation or milestone completion, start and measurement are locked; archive and create a replacement to change them. Restore from the Archived status filter.
- **Goal details.** Record absolute values with an IST date and optional note. Correct an entry to retain its previous value in history. [Progress rules](docs/PRD.md#6-goals-and-vision-board) support either direction. Review a date range, edit milestone order and link existing tasks and habits. Open a linked name for its current record. Completing a source action leaves goal progress unchanged. Today highlights up to three next milestones.
- **Vision board.** Choose a year, add its optional statement and open any overlapping goal. A goal with no end date continues through subsequent years. The board includes archived goals and shows current progress.
- **Journal → Add journal entry.** Choose an IST date, one of seven private entry types, an optional title and mood, and write your entry. Opt in to **Show on personal timeline**. Date and type lock after saving; each edit keeps the previous version selectable on the entry. Archive and restore are reversible; nothing is permanently deleted. Search by text, date range, type and archived state, and page older results.
- **Reviews.** Open Journal → Reviews, or use Today's Morning reflection and Evening review links (they never show journal text). Morning has three prompts and no metrics; Evening has four prompts; Week, Month, Quarter and Year have one prompt. Day–Year reviews save a frozen snapshot of task, habit and goal evidence aligned to IST periods. Editing writing keeps the snapshot; **Refresh evidence** adds a new version with fresh metrics. Select saved versions to compare history.
- **Export.** Journal → Export defaults to metadata only (dates, types, moods, versions and capture times). Choose entries, review snapshots and optionally **Include entry text and review evidence**. Nothing is fetched until **Prepare export**; changing options hides stale results. Preview or download the JSON.
- **Tasks.** Add a title and save. Today defaults to today's plan; Inbox defaults to unplanned, including tasks with only a deadline. Optionally add a description, priority and a suggested or custom category. Use **All tasks** or **Inbox** to search titles and descriptions, apply filters and reset them.
- **Habits → Add habit.** Choose boolean, avoidance, numeric or duration (minutes), a start date from today, routine and display order. Select weekdays or Daily. Type and start stay fixed. Edit the name, group or order immediately. Rule changes and permanent retirement take effect tomorrow at the earliest.
- **Weekly history.** Choose the habit date to inspect its Monday–Sunday week. The legend distinguishes a scheduled day without a log (`?`), rest (`–`), upcoming work (`·`) and an unavailable read (`!`). Use **Retry history** to reload missing dates.
- **Today** also shows scheduled habits, grouped separately from tasks. Tap the check to complete or undo, explicitly confirm avoidance or failure, or use **Log** to record an amount. Use **…** or **Log** for an excuse or correction. Select the name to inspect history, edit or retire. Select a date to correct a past scheduled day. [Streak and consistency examples](docs/PRD.md#5-habits-and-routines) explain missing days and exclusions.
- **Today** shows each open task once: deadlines through today, then selected focus, timed and untimed plans, then missed plans. Use a row’s **…** menu to select up to three focus tasks each IST day, remove one or reschedule. Focus leaves dates and priority alone. Progress counts distinct tasks completed today and still done, divided by those tasks plus the open tasks shown here. No ratio appears without a denominator.
- **Daily review** shows the latest recorded completion of each task on the selected date, including reopened tasks. It also shows work still open now using current dates and that day's selections. Open a title → **Task history** for individual transitions. Older history is limited to preserved completion timestamps.
- **Upcoming** navigates Monday–Sunday weeks. Use **Tomorrow** or add beside any day. The row menu keeps plan time when moving to today, tomorrow, the next strictly later Monday or a chosen date. Returning to Inbox clears both plan fields. Deadlines remain separate.
- The [Midnight Iris interface](docs/DESIGN_SYSTEM.md) opens in dark mode. Switch themes from More or the sidebar. Select a title to edit, and use **More or Owner account → Sign out** in cloud mode.
- Plan and deadline are separate. Missed plans retain their date. Deadlines sort first, with timed deadlines before date-only deadlines on the same date. A date-only deadline becomes overdue at the next India Standard Time (IST) midnight. The visible clock updates every 15 seconds and on resume. Cloud deadline alerts depend on your reminder settings and registered devices.
- Cloud reads fetch all active pages by ID, checking counts even on short pages. Completed pages in All tasks and Inbox contain up to 30 matches, latest update first, then descending ID. Use **Load older completed tasks** for more. A full refresh, search, history lookup or save resets paging.
- Opening or returning to the tab triggers a refresh, with rapid events coalesced. **Refresh** reads tasks and visible habit, goal and journal data. **Last sync** tracks the task snapshot. Habit, goal and journal failures show their own retry and last successful read when available. A failed background read keeps prior results for the same view with a warning. Journal writing, search terms and review answers stay in request bodies and private storage.
- Retry an unconfirmed save with unchanged inputs while the editor remains open. On a version conflict, copy your edits, cancel, reopen the latest task and reconcile. Reloading or losing access clears drafts.

There is no continuous sync or offline cloud write queue. A concurrent write during a full read can require retry. All active tasks must fit in one API response and client memory, so very large collections can hit hosting limits. Private receipts retain prior payloads indefinitely. See [open reliability work](docs/BACKLOG.md).

## Install, update and reconnect

Open the configured HTTPS site in a regular browser window. Choose **Install LifeOS** on the sign-in screen, in **More** or under **Owner account** when offered. Otherwise choose **How to install**:

- **Android Chrome:** ⋮ → Add to Home screen → Install.
- **Windows Chrome:** use the address-bar install icon or ⋮ → Cast, save, and share → Install page as app.
- **Windows Edge:** use the address-bar install icon or … → Apps → Install this site as an app. Menu labels vary by version and policy.

Launch from the home screen or Windows Start. Standalone windows hide installation controls. Installation grants no access by itself. The development preview has no install controls or worker.

After one successful online visit with the worker active, an unreachable `/` shows **Try again**. In an open window, offline and stale notices mean the displayed data may be old. Keep the window open to preserve drafts. Reconnect to refresh access and the current views, then explicitly retry unconfirmed saves. Nothing queues for upload. Signing out, detected expiry and manual reloads clear in-memory drafts. Remote revocation requires a server check.

When **Update available** appears, resolve edits and saves, then choose **Update and reload** in each window when ready. Other tabs stay open. For worker failures, reconnect and select **Retry update**. If that fails, finish edits, close all LifeOS windows and reopen online. Check HTTPS, `/sw.js` delivery and browser site permissions before changing storage settings.

## Local development on Windows

Install Git for Windows and Node.js 24 LTS with npm (project requires Node ≥24; CI uses 24). Use an authorized checkout of `princekumardevs/lifeos`, or extract the source ZIP. Open a Command Prompt in the folder containing `package.json`. Run commands separately:

```bat
node -v
git --version
npm ci
npm run dev
```

Open <http://localhost:3000>. Keep this origin consistent; stop another server using port 3000 first. With cloud settings absent or incomplete, development uses **Local preview · This browser only**. Check that label before entering synthetic data. Add a task, change its plan, verify its deadline, complete it and reload. Close older tabs if an IndexedDB upgrade is blocked. Preview data is disposable and never migrates to cloud storage. Stop with Ctrl+C.

**When all four settings are present, even the development server uses the cloud.** Use a separate development Supabase project with synthetic data. An unconfigured production build shows setup incomplete.

### Checks

```bat
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Install Chromium once if needed. Build first and stop other Next development servers before browser tests. Playwright uses isolated loopback ports 3127 (preview) and 3128 (built shell with synthetic settings); `CHROMIUM_PATH` can select a compatible executable. Node tests use synthetic data, mocked transport and in-memory PGlite. See [testing and CI](docs/TESTING.md) for coverage and hosted checks.

## Configure a new development cloud

1. Create a separate [Supabase project](https://supabase.com/dashboard) in a suitable region. Check plan terms and store its database password in a password manager. Keep FitTrack separate. On a **fresh project only**, run the [initial migration](supabase/migrations/202612220001_tasks.sql), [daily planning](supabase/migrations/202612270001_daily_planning.sql), [habits](supabase/migrations/202612270002_habits.sql), [goals](supabase/migrations/202612270003_goals.sql), [journal/reviews](supabase/migrations/202612270004_journal_reviews.sql), [reminders](supabase/migrations/202612280001_reminders.sql) and [career](supabase/migrations/202612280002_career.sql) once each in SQL Editor. For populated projects follow the [upgrade order](docs/DATABASE.md#phase-8-upgrade-order).
2. In Command Prompt run `copy .env.example .env.local` only if no local file exists. Edit the local file privately. Use Supabase Connect or API settings for the URL and publishable key.

| Server setting | Development value or source |
| --- | --- |
| `APP_ORIGIN` | `http://localhost:3000` or `http://localhost:3000/`; HTTP(S) origin only, without credentials, paths, query or fragment |
| `OWNER_EMAIL` | Exact verified Google email for this environment |
| `SUPABASE_URL` | Development project's URL |
| `SUPABASE_PUBLISHABLE_KEY` | Same project's publishable key |
| `FITTRACK_API_URL` | Optional trusted HTTPS FitTrack origin; root only, no credentials, path, query or fragment |
| `FITTRACK_INTEGRATION_TOKEN` | Optional server-only 64-character hexadecimal FitTrack credential; never expose to the browser |

Keep the repository private. Check `git status --short` before sharing changes. Only the environment template belongs in Git. Never place database passwords, service role keys, Supabase secret keys or Google client secrets in the app settings.

### Google OAuth and owner registration

1. Copy the callback URL shown by Supabase Authentication → Providers → Google (normally `https://<project-ref>.supabase.co/auth/v1/callback`).
2. In [Google Cloud](https://console.cloud.google.com/) configure Branding and Audience. For a personal Gmail account use External, Testing and the owner's test address. Request basic identity only (`openid`, `email`, `profile`). Create a Web application OAuth client with the **Supabase callback** as its authorized redirect URI.
3. Enter the client ID and secret in the Supabase Google provider, enable it and disable unused methods such as email/password. Set Supabase Site URL to `http://localhost:3000` and allow the **application callback** `http://localhost:3000/auth/callback`.
4. Restart development, choose **Continue with Google** and expect to return to sign-in before registration. Under Supabase Authentication → Users verify the exact account and copy its Auth UUID. If absent, check both redirects and the test audience.
5. For this fresh project, substitute that verified UUID in SQL Editor once. Never register an email or an unknown account.

   ```sql
   insert into life_private.owner (uid) values ('PASTE-YOUR-USER-UUID-HERE');
   ```

6. Sign in again, save a synthetic task and confirm its row in `public.tasks`. Verify it after refresh and in another browser. Verify non-owner denial in isolation. The application checks provider, confirmed email and owner UUID. Provider admission can still create other identity records. See [security](docs/SECURITY.md).

## Vercel deployment and recovery

**Existing installation at `75bba2e`:** Phase 7A changes no SQL, OAuth settings, environment variables or dependencies. Rehearse two successive builds on one isolated HTTPS staging origin using the [device checklist](docs/TESTING.md#phase-7a-verification). Verify `/manifest.webmanifest`, PNGs and `/sw.js` are served directly without redirects and private responses stay no-store. After approval deploy the normal Next.js build on the same origin. Keep the last known good build for rollback; verify worker replacement and reopen online after resolving drafts. Never rerun applied migrations.

Rolling back to a build without `/sw.js` can leave an existing registration on a device. The worker still uses the network for the workspace. If necessary, after resolving drafts, unregister only the LifeOS worker for that origin in browser developer tools, close all LifeOS windows and reopen online. Avoid clearing site data.

The production site already exists. For an authorized new setup, import the private repository at [Vercel](https://vercel.com/new), select Next.js, Node 24, repository root and default build. A first deploy without settings can establish a stable origin. Use a separately configured production Supabase project. Verify its schema and owner registration before use. Set Supabase Site URL to the production HTTPS origin and allow that origin's `/auth/callback` URL. Google still redirects to Supabase. Keep localhost on the development project.

Set the four variables for **Production** only with the production project and exact `APP_ORIGIN`, then redeploy when authorized. Keep previews isolated. Follow the [release checks](docs/TESTING.md) on Android and Windows, including signed-out `GET /api/tasks` (401 when configured), owner isolation and sign-out. Hosted acceptance remains open.

- **Login loop:** check the provider, audience, verified email, owner UUID, domain and both callback URLs. **Save blocked:** check the exact origin, including protocol and port. Restart or redeploy after setting changes.
- **FitTrack unavailable:** **Not configured** means server settings are absent or invalid; **Temporarily unavailable** covers source outage, timeout, rate limit, credential rejection, unsupported schema or date mismatch. Keep tasks usable and use explicit retry. To rotate the credential, pause reads, replace the FitTrack SHA-256 digest on every API instance, replace the LifeOS token, verify the old token fails, then resume. To revoke, remove the FitTrack digest and LifeOS token. No FitTrack data or migrations are involved.
- **Service unavailable:** check configuration and provider health, then retry. Preserve drafts before reloading. See [error handling](docs/ARCHITECTURE.md).
- **Recovery:** check [Supabase backups](https://supabase.com/docs/guides/platform/backups), keep independent encrypted copies and rehearse an isolated restore including identity mapping. Follow the [recovery procedure](docs/SECURITY.md#backup-and-recovery). Production recovery is unverified; use sample data until authorization and recovery are verified.

## Documentation index

| Question | Reference |
| --- | --- |
| What should LifeOS do? | [Product requirements](docs/PRD.md) · [Design system](docs/DESIGN_SYSTEM.md) |
| How does it work? | [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Decisions](docs/DECISIONS.md) |
| What may connect or run automatically? | [Integrations](docs/INTEGRATIONS.md) · [Automations](docs/AUTOMATIONS.md) |
| How do we protect and check it? | [Security](docs/SECURITY.md) · [Testing](docs/TESTING.md) · [Agent instructions](AGENTS.md) |
| What is next and what changed? | [Roadmap](docs/ROADMAP.md) · [Backlog](docs/BACKLOG.md) · [Changelog](docs/CHANGELOG.md) |
