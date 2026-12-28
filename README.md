# LifeOS 2027

[Repository](https://github.com/princekumardevs/lifeos) · [Production](https://lifeos-beta-azure.vercel.app) · [Roadmap](docs/ROADMAP.md)

LifeOS is a private web app for one owner, designed for an Android phone and Windows laptop. The owner reports Phase 4 deployed at `3df29e5`. Phases 5 goals/vision board and 6 journal/reviews are implemented locally, pending migrations and hosted acceptance. The 2027 milestone does not limit which years the planner supports.

**Stack:** Next.js App Router, React, strict TypeScript, Tailwind CSS, Zod, Supabase Auth and PostgreSQL with row-level security (RLS). IndexedDB powers a development preview. GitHub Actions runs checks; Vercel hosts the app.

## Using the planner

- **Goals → Add goal.** Choose a numeric target or equally weighted milestones. Enter a category or use a suggestion. Choose custom dates or fill a week, month, quarter or year around the start. Lower display orders come first. After an observation or milestone completion, start and measurement are locked; archive and create a replacement to change them. Restore from the Archived status filter.
- **Goal details.** Record absolute values with an IST date and optional note. Correct an entry to retain its previous value in history. [Progress rules](docs/PRD.md#6-goals-and-vision-board) support either direction. Review a date range, edit milestone order and link existing tasks and habits. Open a linked name for its current record. Completing a source action leaves goal progress unchanged. Today highlights up to three next milestones.
- **Vision board.** Choose a year, add its optional statement and open any overlapping goal. A goal with no end date continues through subsequent years. The board includes archived goals and shows current progress.
- **Journal → Add journal entry.** Choose an IST date, one of seven private entry types, an optional title and mood, and write your entry. Opt in to **Show on personal timeline**. Date and type lock after saving; each edit keeps the previous version selectable on the entry. Archive and restore are reversible; nothing is permanently deleted. Search by text, date range, type and archived state, and page older results.
- **Reviews.** Open Journal → Reviews, or use Today's Morning reflection and Evening review links (they never show journal text). Morning has three prompts and no metrics; Evening has four prompts; Week, Month, Quarter and Year have one prompt. Day–Year reviews save a frozen snapshot of task, habit and goal evidence aligned to IST periods. Editing writing keeps the snapshot; **Refresh evidence** adds a new version with fresh metrics. Select saved versions to compare history.
- **Export.** Journal → Export defaults to metadata only (dates, types, moods, versions and capture times). Choose entries, review snapshots and optionally **Include entry text and review evidence**. Nothing is fetched until **Prepare export**; changing options hides stale results. Preview or download the JSON.
- **Tasks.** Add a title and save. Today defaults to today's plan; Inbox defaults to unplanned, including tasks with only a deadline. Optionally add a description, priority and a suggested or custom category. Use **All tasks** or **Inbox** to search titles and descriptions, apply filters and reset them.
- **Habits → Add habit.** Choose boolean, avoidance, numeric or duration (minutes), a start date from today, routine and display order. Select weekdays or Daily. Type and start stay fixed. Edit the name, group or order immediately. Rule changes and permanent retirement take effect tomorrow at the earliest.
- **Today** also shows scheduled habits, grouped separately from tasks. Tap the check to complete or undo, explicitly confirm avoidance or failure, or use **Log** to record an amount. Use **…** or **Log** for an excuse or correction. Select the name to inspect history, edit or retire. Select a date to correct a past scheduled day. [Streak and consistency examples](docs/PRD.md#5-habits-and-routines) explain missing days and exclusions.
- **Today** shows each open task once: deadlines through today, then selected focus, timed and untimed plans, then missed plans. Use a row’s **…** menu to select up to three focus tasks each IST day, remove one or reschedule. Focus leaves dates and priority alone. Progress counts distinct tasks completed today and still done, divided by those tasks plus the open tasks shown here. No ratio appears without a denominator.
- **Daily review** shows the latest recorded completion of each task on the selected date, including reopened tasks. It also shows work still open now using current dates and that day's selections. Open a title → **Task history** for individual transitions. Older history is limited to preserved completion timestamps.
- **Upcoming** navigates Monday–Sunday weeks. Use **Tomorrow** or add beside any day. The row menu keeps plan time when moving to today, tomorrow, the next strictly later Monday or a chosen date. Returning to Inbox clears both plan fields. Deadlines remain separate.
- The [Obsidian interface](docs/DESIGN_SYSTEM.md) opens in dark mode. Switch themes from the header or sidebar. Use **+** to add a task, select a title to edit, and use **Owner account → Sign out** in cloud mode.
- Plan and deadline are separate. Missed plans retain their date. Deadlines sort first, with timed deadlines before date-only deadlines on the same date. A date-only deadline becomes overdue at the next India Standard Time (IST) midnight. The visible clock updates every 15 seconds and on resume. **Deadlines do not send alerts.**
- Cloud reads fetch all active pages by ID, checking counts even on short pages. Completed pages in All tasks and Inbox contain up to 30 matches, latest update first, then descending ID. Use **Load older completed tasks** for more. A full refresh, search, history lookup or save resets paging.
- Opening or returning to the tab triggers a refresh, with rapid events coalesced. **Refresh** reads tasks and visible habit, goal and journal data. **Last sync** tracks the task snapshot. Habit, goal and journal failures show their own retry and last successful read when available. A failed background read keeps prior results for the same view with a warning. Journal writing, search terms and review answers stay in request bodies and private storage.
- Retry an unconfirmed save with unchanged inputs while the editor remains open. On a version conflict, copy your edits, cancel, reopen the latest task and reconcile. Reloading or losing access clears drafts.

There is no continuous sync or offline cloud write queue. A concurrent write during a full read can require retry. All active tasks must fit in one API response and client memory, so very large collections can hit hosting limits. Private receipts retain prior payloads indefinitely. See [open reliability work](docs/BACKLOG.md).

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

1. Create a separate [Supabase project](https://supabase.com/dashboard) in a suitable region. Check plan terms and store its database password in a password manager. Keep FitTrack separate. On a **fresh project only**, run the [initial migration](supabase/migrations/202612220001_tasks.sql), [daily planning](supabase/migrations/202612270001_daily_planning.sql), [habits](supabase/migrations/202612270002_habits.sql), [goals](supabase/migrations/202612270003_goals.sql) and [journal/reviews](supabase/migrations/202612270004_journal_reviews.sql) once each in SQL Editor. For populated projects follow the [upgrade order](docs/DATABASE.md#phase-6-upgrade-order).
2. In Command Prompt run `copy .env.example .env.local` only if no local file exists. Edit the local file privately. Use Supabase Connect or API settings for the URL and publishable key.

| Server setting | Development value or source |
| --- | --- |
| `APP_ORIGIN` | `http://localhost:3000` or `http://localhost:3000/`; HTTP(S) origin only, without credentials, paths, query or fragment |
| `OWNER_EMAIL` | Exact verified Google email for this environment |
| `SUPABASE_URL` | Development project's URL |
| `SUPABASE_PUBLISHABLE_KEY` | Same project's publishable key |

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

**Existing installation:** apply outstanding forward migrations in order before deploying this application. The owner-reported Phase 4 deployment needs Phase 5 first, then [Phase 6](docs/DATABASE.md#phase-6-upgrade-order). Rehearse on synthetic staging, verify an independent backup and obtain authorization first.

The production site already exists. For an authorized new setup, import the private repository at [Vercel](https://vercel.com/new), select Next.js, Node 24, repository root and default build. A first deploy without settings can establish a stable origin. Use a separately configured production Supabase project. Verify its schema and owner registration before use. Set Supabase Site URL to the production HTTPS origin and allow that origin's `/auth/callback` URL. Google still redirects to Supabase. Keep localhost on the development project.

Set the four variables for **Production** only with the production project and exact `APP_ORIGIN`, then redeploy when authorized. Keep previews isolated. Follow the [release checks](docs/TESTING.md) on Android and Windows, including signed-out `GET /api/tasks` (401 when configured), owner isolation and sign-out. Hosted acceptance remains open.

- **Login loop:** check the provider, audience, verified email, owner UUID, domain and both callback URLs. **Save blocked:** check the exact origin, including protocol and port. Restart or redeploy after setting changes.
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
