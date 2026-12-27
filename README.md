# LifeOS 2027

[Repository](https://github.com/princekumardevs/lifeos) · [Production](https://lifeos-beta-azure.vercel.app) · [Roadmap](docs/ROADMAP.md)

LifeOS is a private web app for one owner, designed for an Android phone and Windows laptop. Today it is a deployed task planner. The longer-term goal is one place to capture, plan and review daily life. The PWA, reminders, richer planning, habits, goals, integrations and optional AI are planned. The 2027 milestone does not limit which years the planner supports.

**Stack:** Next.js App Router, React, strict TypeScript, Tailwind CSS, Zod, Supabase Auth and PostgreSQL with row-level security (RLS). IndexedDB powers a development preview. GitHub Actions runs checks; Vercel hosts the app.

## Using the planner

- Add, edit, complete or reopen a task. **Today** includes today's plans, missed plans and unfinished work due today or earlier. New tasks there default to today. **Inbox** shows unplanned tasks. **All tasks** includes all active work and paged completed history.
- The [Obsidian interface](docs/DESIGN_SYSTEM.md) opens in dark mode. Switch themes from the header or sidebar. Use **+** to add a task, select a title to edit, and use **Owner account → Sign out** in cloud mode.
- Plan and deadline are separate. Missed plans retain their date. Deadlines sort first, with timed deadlines before date-only deadlines on the same date. A date-only deadline becomes overdue at the next India Standard Time (IST) midnight. The visible clock updates every 15 seconds and on resume. **Deadlines do not send alerts.**
- Cloud reads fetch all active pages by ID, checking counts even on short pages. Completed pages contain up to 30 tasks, latest update first, then descending ID. Today and Inbox show matching recent completions. Use **All tasks → Load older completed tasks** for more. Saving or refreshing resets history to the first page.
- Opening or returning to the tab triggers a refresh, with rapid events coalesced. Use **Refresh** for a new read. **Last sync** tracks the last successful full read or save. Retry a failed first load; a failed background read keeps prior results with a warning.
- Retry an unconfirmed save with unchanged inputs while the editor remains open. On a version conflict, copy your edits, cancel, reopen the latest task and reconcile. Reloading or losing access clears drafts.

There is no continuous sync or offline cloud write queue. Concurrent changes between reads can temporarily hide a task; refresh again. All active tasks must fit in one API response and client memory, so very large collections can hit hosting limits. Private receipts retain prior payloads indefinitely. See [open reliability work](docs/BACKLOG.md).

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

Install Chromium once if needed. Stop other Next development servers for this project before browser tests. Playwright starts an isolated preview at `http://127.0.0.1:3127`; `CHROMIUM_PATH` can select a compatible executable. Node tests use synthetic data, mocked transport and in-memory PGlite. See [testing and CI](docs/TESTING.md) for coverage and hosted checks.

## Configure a new development cloud

1. Create a separate [Supabase project](https://supabase.com/dashboard) in a suitable region. Check plan terms and store its database password in a password manager. Keep FitTrack separate. On a **fresh project only**, run the full [initial migration](supabase/migrations/202612220001_tasks.sql) once in SQL Editor. Confirm `public.tasks` and the private schema. Never reset a populated project this way. Phase 0.2 added no SQL.
2. In Command Prompt run `copy .env.example .env.local` only if no local file exists. Edit the local file privately. Use Supabase Connect or API settings for the URL and publishable key.

| Server setting | Development value or source |
| --- | --- |
| `APP_ORIGIN` | `http://localhost:3000`, no trailing slash |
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
