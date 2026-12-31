# Testing and verification

Use the smallest check that can disprove the change's main assumptions. Record environment, scope, exact outcomes and gaps. Local simulations cannot establish hosted authorization or device behavior.

## Commands and isolation

Use Node 24 for parity with CI. Run `npm ci` in a fresh development checkout. Commands come from [package.json](../package.json).

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts Next development on `127.0.0.1`, normally port 3000. With all four settings present it uses cloud data. |
| `npm run lint` | ESLint on `app` and `lib`. It does not lint Markdown or run tests. |
| `npm run typecheck` | `tsc --noEmit` under the repository's strict configuration. |
| `npm test` | `node --test tests/*.test.mjs`: domain, sync, simulated service and in-memory SQL tests. |
| `npm run build` | `next build`; validates the production bundle. |
| `npm run start` | `next start` for an existing build. Missing settings show setup incomplete. |
| `npm run e2e` | Build first. `playwright test` uses isolated preview and production-mode loopback servers. |

Use synthetic accounts, IDs and content only. Never use personal production records in automated tests, snapshots, screenshots or fixtures. Keep production credentials out of CI and local tests. Stop other dev servers for this checkout before browser tests. Install the browser once with `npx playwright install chromium` if needed; `CHROMIUM_PATH` optionally selects a compatible executable.

The [Playwright configuration](../playwright.config.ts) launches a fresh server on `http://127.0.0.1:3127`, sets loopback origins, overrides the owner and publishable key to empty, points Supabase to a non-service loopback port and disables server reuse. Each [browser test](../tests/preview.spec.ts) checks the task API returns 503 with no-store and blocks browser requests outside that origin. Keep these safeguards. The default viewport is **390 × 844 Chromium**.

[Access tests](../tests/access.spec.ts) use a second loopback server at port 3128 running `next start` with a synthetic owner, dummy key, root-slash origin and loopback-only provider. The session-loss test intercepts the task transport. Never follow the OAuth redirect in these checks. Run build, typecheck and browser tests sequentially because Next regenerates `.next` type declarations.

## Evidence levels

| Environment | Existing evidence and appropriate use |
| --- | --- |
| Local unit and browser | [Task tests](../tests/tasks.test.mjs) cover validation, views, sorting and IST. [Sync tests](../tests/sync.test.mjs) use controllable requests, including ones that ignore cancellation. [Journal tests](../tests/journal.test.mjs) cover review periods, prompts, evidence summaries, ratios, strict contracts and query matching. Browser tests exercise actual UI and IndexedDB in a mobile-sized window. |
| Simulated integration and database | [API tests](../tests/api.test.mjs) use synthetic identity responses and the installed Supabase query builder with in-memory fetch. Task, habit, goal and journal tests execute their migrations inside PGlite with test roles, `auth.users` and a stub `auth.uid()`. These cover SQL enforcement without hosted Auth, a real gateway or separate database connections. |
| Hosted staging | Use a separate project, synthetic data, exact test redirects and deployed HTTPS configuration. Exercise real provider, session cookies, transport, concurrent clients, quotas and migration behavior when authorized. No dedicated environment is assumed. |
| Actual production | Only approved, minimal manual checks on the exact production origin. Record sanitized outcomes separately. Never run the automated suite against production or change its owner registration for a test. |

**Historical Phase 0.2 baseline:** the owner reports 23 Node and 6 browser tests passing (29 total), TypeScript, ESLint, build and GitHub Actions passing, and a successful Vercel deployment. Source inventory at `c14da03` is 5 task, 8 API, 10 sync and 6 browser cases. Counts are descriptive. Recalculate from current files and distinguish declarations from actual run results.

### Phase 1 local verification

Windows, Node 26.15.1, Chromium headless shell 161.0.8219.4. The pre-change run passed lint, typecheck, build, 23 Node and 6 browser cases after installing the matching browser. The Obsidian run passed the same checks with **23 Node and 9 browser cases**. The new Playwright coverage exercises theme persistence, sidebar collapse, narrow reflow, reopen, modal keyboard handling, validation, draft confirmation, focus restoration and stale refresh recovery. The 360 × 340 viewport simulates reduced height; it cannot reproduce a physical keyboard.

Additional one-off checks, separate from CI:

- Reviewed local synthetic captures at 320, 360, 390, 430, 768, 1024 and 1440 CSS px. Checked document and editor width, 200% root text sizing and mobile buttons at least 48px square. In isolated IndexedDB, exercised capture, failed save, retry, edit, complete, reopen and stale refresh at each width. A separate local production build used loopback-only settings and intercepted task responses for loading, 401, 403, 503 and access loss during save. An unconfigured production server showed setup incomplete.
- Axe-core 4.14.1 reported no violations for the WCAG A/AA rules scanned after corrections. At 390 and 1440px, checks covered Today in both themes, editor, Inbox, All tasks, loading, initial error, signed out, forbidden and setup; desktop also covered collapsed navigation. This is automated evidence only. Check TalkBack, device orientation, browser back and native keyboard behavior on hardware (REL-006, REL-010).
- One unthrottled Web Vitals 6.2.3 sample per width for the production build over loopback, 11 synthetic active and 3 completed rows, mocked API, opening Today, switching views and typing in the editor. **390 × 844:** LCP 408ms, INP 24ms, CLS 0. **1440 × 900:** LCP 136ms, INP 24ms, CLS 0. These lab samples fall within the [targets](DESIGN_SYSTEM.md#acceptance-and-measurement). Real network, device and field percentiles remain unmeasured.

### Phase 2 local verification

Windows, Node 26.15.1 and Chromium. Baseline: lint, typecheck, production build, 23 Node and 9 browser cases passed. Before fixing REL-001 the new isolated reopen test failed with zero rows. It now exercises a retryable failure while large active sets and precise history cursors remain covered.

Final local run: lint, standalone typecheck and production build passed, **32 Node tests and 15 Playwright tests passed**. Reviewed 36 synthetic captures across both themes, fixed wrapping on the Filters button and checked the revised editor layout. Two browser tabs competed for the third focus selection: one conflict, three selections on both clients after refresh. No hosted sign-in, production isolation, backup recovery, physical-device timing or screen-reader result is implied.

The SQL suite applies both migrations to empty and populated synthetic databases. It checks old receipt replay, untouched versions and timestamps, nullable metadata, owner isolation, competing versions, three focus slots, search and rollback after a forced activity failure. PGlite serializes operations on one connection. Verify real simultaneous transactions, gateway limits and effective permissions separately in staging.

One-off PGlite `EXPLAIN ANALYZE` with 3,000 synthetic completed tasks under the authenticated owner role: a day-range lookup used `completions_by_day`, per-task lookup used `activity_by_task`, and completed search used a function scan with outer sort. Measure actual latency and response size in staging (REL-008).

Set `LIFEOS_SCREENSHOTS` to an absolute directory outside the repository before `npm run e2e` to save nine synthetic screens at 360, 390, 768 and 1440 CSS px. The reflow test checks horizontal overflow, filter wrapping and mobile row/navigation targets. Inspect readability, modal scrolling, timing and touch on hardware as well.

### Phase 4 local verification

Baseline `b2f4605` on Windows, Node 26.15.1: lint, typecheck, build, 32 Node and 15 Chromium tests passed; zero failures and skips. Application settings were overridden with loopback and synthetic values for builds and browser checks.

Final local run: lint, standalone typecheck and production build passed. **42 Node + 20 Chromium = 62 passed, 0 failed, 0 skipped.** All 47 prior cases remain. The access fixture isolates the new habit request and checks its origin and private responses. The task refresh regression exposed competing status announcements; task and habit retries now refresh their own source. The global refresh still requests both visible sources. Visual checks produced 44 habit screenshots across four widths, including both themes. Corrected narrow row overflow, progress bar styling and tablet statistics layout.

[Habit tests](../tests/habits.test.mjs) exercise date rules, quantities, missing outcomes, eligibility, historical changes, the private API, both upgrade paths, RLS, revoked writes, receipt collisions, version conflicts, correction rollback and SQL versus preview streaks. PGlite uses one connection and a stub identity. [Browser flows](../tests/habits.spec.ts) use isolated IndexedDB. [Access checks](../tests/access.spec.ts) use the built loopback shell with mocked authenticated projections for failures, retry and session loss. Set `LIFEOS_SCREENSHOTS` outside Git for synthetic habit captures at 360, 390, 768 and 1440px. Inspect both themes, the calendar symbols and legend, keyboard focus, dialog scrolling, routine grouping, progress, errors and stale content.

One-off local PGlite sample: 24 synthetic daily habits × 365 days (8,760 logs), every ninth day unsuccessful. Six authenticated reads per view, including Zod validation and JSON conversion in the client driver. Day: 24 logs, 9,041 serialized bytes, 5.9–23.6 ms. Detail: 50 logs including the selected day for all habits, 11,858 bytes, 9.0–11.7 ms. `EXPLAIN ANALYZE` of the individual day and per-habit 31-day lookups used `habit_logs_by_day` and `habit_logs_pkey` respectively. These measurements exclude hosting, network and rendering.

Before release, [rehearse the migration](DATABASE.md#phase-4-upgrade-order) and recovery. In authorized staging verify the real gateway and roles, grant denial, simultaneous edits on separate connections, lost-response replay, expiry during logging, resume at IST midnight, historical correction after a target change, retired history and unchanged task progress. Check TalkBack, Windows keyboard and zoom, native numeric input and reachability on actual hardware.

### Phase 5 local verification

Baseline `3df29e5` on Windows: lint, standalone typecheck, production build, 42 Node tests and 20 Chromium tests passed. Builds use synthetic loopback overrides. The preview and configured loopback servers exercise separate modes.

Final local run, Node 26.15.1: lint, standalone typecheck and production build passed. **51 Node + 24 Chromium = 75 passed, 0 failed, 0 skipped.** Includes all 62 previous cases. Inspected 48 synthetic goal screenshots across both themes, adjusted narrow milestone controls and dates, expanded dock spacing in Goals and aligned desktop board cards. A repeat run exposed a selection reset while linking two actions quickly; the picker now waits for the pending save. The browser flow verifies both links, completion and retirement across an IST month boundary.

[Goal tests](../tests/goals.test.mjs) cover measurement direction, precision, ordering, corrections, date ranges, archival, independent year statements, milestones and the API. PGlite checks fresh and populated migrations, compares prior data including receipts before and after, rejects cross-owner links and direct writes, and forces a version failure after history insertion to verify rollback. The observation key plan check disables sequential scans to test index availability on a tiny fixture; it does not measure hosted performance. PGlite uses one connection.

[Goal browser flows](../tests/goals.spec.ts) cover creation, review, corrections, source navigation, completion, ordering, recovery, competing edits, both themes and reflow. [Access checks](../tests/access.spec.ts) cover private responses, foreign origins, independent failure, same-request retry and session denial. Set `LIFEOS_SCREENSHOTS` to a directory outside Git for 12 synthetic goal captures at each of 360, 390, 768 and 1440px.

Before release, follow the [upgrade order](DATABASE.md#phase-5-upgrade-order). Verify actual hosted privileges and identity, recovery, multi-connection contention, real gateway errors, privacy of platform logs, and response size with longer histories. Verify Android keyboard and TalkBack, Windows keyboard and zoom, cross-device refresh, linked source changes and IST rollover on real hardware.

### Phase 6 local verification

Baseline `db63b51` on Windows, Node 26.15.1: lint, typecheck, production build, 51 Node tests and 24 Chromium tests passed. Builds use synthetic loopback overrides.

Final local run: lint, standalone typecheck and production build passed. **58 Node + 29 Chromium = 87 passed, 0 failed, 0 skipped.** Includes all 75 previous cases. Added seven Node tests and five browser tests: three journal flows, session expiry clearing private journal content and an open draft, and header reachability at 320px.

[Journal tests](../tests/journal.test.mjs) cover the strict item, query, request and result contracts, IST review ranges and period prompts, Morning/Day/Week–Year prompt counts, task/habit/goal evidence summaries, ratios, combined habit consistency, future-period rejection and request-matching. PGlite applies the full migration chain to empty and populated synthetic databases, checks prior inventory is unchanged, and exercises owner CRUD, revisions, receipts, archive/restore, timeline, list search/filter/paging, metadata/content export, Morning/Day/Week/Month/Year reviews, frozen snapshots, refresh capture, current-day exclusions, RLS, revoked direct writes, anonymous denial, input guards and API authorization/error mapping. PGlite uses one connection; real concurrent transactions, forced mid-write rollback, lost-response replay and hosted grants remain for staging.

[Journal browser flows](../tests/journal.spec.ts) use isolated IndexedDB. They cover backdated entries, revisions, search/filter/paging, archive/restore, opt-in timeline, lazy metadata/content export and stale-result hiding, Morning/Day/period reviews with frozen and refreshed evidence, save failure, stale refresh and competing edits retaining drafts, plus Today's private links and omission of journal text. [Access checks](../tests/access.spec.ts) cover private no-store journal responses, foreign-origin and signed-out denial, confirmed access loss clearing private content and an open draft, and 320px header targets without overflow. Set `LIFEOS_SCREENSHOTS` to a directory outside Git for synthetic journal captures; reviewed empty, editor, review, saved-evidence, export, error and stale-recovery screens at 360, 390, 768 and 1440px, plus the light-theme export capture. Adjusted narrow filter/export labels to stack above controls.

Before release, follow the [upgrade order](DATABASE.md#phase-6-upgrade-order). Apply [the migration](../supabase/migrations/202612270004_journal_reviews.sql) to empty and populated synthetic staging, verify hosted RLS and function grants, revision and receipt behavior under competing transactions, lost-response replay, real gateway failures, private logging, backup/restore including revisions and evidence, and Android/Windows keyboard, TalkBack, zoom and IST rollover on real hardware.

### Phase 6.1 local verification

Windows, Node 26.15.1: lint, typecheck and production build passed. **60 Node + 30 Chromium = 90 passed, 0 failed, 0 skipped.** Build and browser checks used synthetic loopback settings.

Before the correction, [PGlite](../tests/journal.test.mjs) lost two historical completions after archiving the completed and reopened steps, and omitted a completion accepted by `save_goal` before the goal's start. [Chromium](../tests/journal.spec.ts) reproduced the archived early completion loss in preview. The corrected checks cover event dates, out-of-period exclusion, next-action selection, unchanged frozen revisions and explicit refresh with receipt replay.

A separate in-memory PGlite check saved an incomplete snapshot with the original SQL, then replaced only `review_evidence` in that test database. Live evidence recovered the archived completion immediately. A writing edit preserved the old snapshot; refresh added the completion to version 3, left revisions 1 and 2 intact and replayed without another version. Function grants were unchanged.

A materialized CTE runs a goal write before a direct evidence read in one SQL statement. The original function saw the new goal. The corrected function uses the statement snapshot and timestamp; the next save and live read both see the goal. This single-connection check complements owner, non-owner and anonymous access tests. Verify concurrent source commits during capture on separate staging connections before release.

### Phase 7A verification

Local environment: Windows, Node 26.15.1, headless Chromium 161.0.8219.4. Lint, standalone typecheck, production build and whitespace checks passed. **62 Node + 38 Chromium = 100 passed, 0 failed, 0 skipped**, retaining the original 90 cases. Two successive production builds emitted distinct worker timestamps. A pixel check of the opaque maskable PNG placed the furthest mark edge within 198px of center (204.8px safe radius).

Use the existing synthetic loopback configuration. [Worker tests](../tests/pwa.test.mjs) exercise the generated fetch handler, including API, callback, query, cross-origin, method, asset and HTTP error boundaries. [Sync tests](../tests/sync.test.mjs) cover reconnect during an in-flight mutation and expiry clearing retry data.

[Chromium tests](../tests/pwa.spec.ts) exercise the built manifest, PNG sizes, metadata, real worker registration, controlled offline launch and retry, cache inventory, failed saves, fresh reads, session loss, local sign-out and preview isolation. The two-tab case changes the worker script URL on the same scope to trigger the real waiting lifecycle. It counts documents, checks save and error guards and preserves the other tab's open draft. Registration failure, installation prompt and standalone display detection are simulated. Set `LIFEOS_SCREENSHOTS` outside Git and run `npm run e2e -- tests/pwa.spec.ts` for synthetic captures in both themes at 320, 360, 390, 768 and 1440 CSS px.

**Pending device acceptance (SYS-002):** rehearse with synthetic data on one authorized HTTPS staging origin. Record OS, browser version, build and outcome separately for Android Chrome, Windows Chrome and Windows Edge.

1. Install from the [browser or contextual control](../README.md#install-update-and-reconnect). Inspect launcher and mask cropping, launch standalone, verify signed-out privacy, Google return, theme, keyboard and safe areas in portrait, landscape and resized windows.
2. Go offline during an edit and save. Verify stale feedback, no confirmation and no queued write. Reconnect and explicitly retry, checking receipt identity and a single committed version. Relaunch offline for the generic screen, then reconnect. Test provider expiry while disconnected and access removal on the next authorized check. Test sign-out across tabs, back navigation and resume.
3. Leave a second editor open and publish another staging build. Check one requested reload, preserved work in other windows, registration failure/retry, unchanged unrelated caches and absence of private Cache Storage entries. Inspect response headers on `/`, `/sw.js`, OAuth and API paths. Rehearse rollback before release.

### Phase 7B verification

Phase 7B.1 local verification on Windows, Node 26.15.1, headless Chromium, Deno 2.9.10 and isolated PostgreSQL 17.12. **89 Node + 43 Chromium = 132 passed**, including the prior 77 + 43. No skips or failures. Two additional Deno tests passed. Lint, typecheck, build, Deno lint/check and whitespace checks passed. Only synthetic data and mocked push transport were used.

- Final dispatch: run `node --test --test-name-pattern="dispatch gate" tests/reminders.test.mjs`. The fixture uses PGlite, the real migration chain, a fixed IST clock and `runReminderWorker`. It commits edits after the last state read, immediately before `reminder_begin_send`. On `c03277a`, six cases sent incorrectly: completion, rescheduling, quiet-hour deferral and skipping, habit logging and a weekly review. The unrelated-edit control passed. The corrected 12 cases also cover master/category disable, device removal, expiry and a date-only lead across midnight. Check zero attempts for rejection, delivery at the replacement time or quiet end, and recovery after undoing a habit log.

- [Node/SQL](../tests/reminders.test.mjs): populated upgrade, RLS and grants, auth and failures, input bounds, versions, receipt replay and sanitization, replacement, revocation, activation, source suppression, lease recovery, stale tokens, lost outcomes, expiry, retention and heartbeat. [Engine](../tests/reminder-engine.test.mjs): IST rollover, quiet hours, date-only fields, separate plan/cutoff, weekday and period, fresh reads, retries, time budget, TTL and stable payloads.
- [Browser](../tests/pwa.spec.ts): built app and real local service-worker registration, mocked owner API and PushManager, explicit permission gesture, denied and unsupported states, keyboard, settings conflict, independent devices, removal, logout, origin and session loss. [VM worker](../tests/pwa.test.mjs): generic copy, invalid messages, stable tags, same-origin focus or root opening, no private interception. Set `LIFEOS_SCREENSHOTS` outside Git for 320, 390 and 1440 px dark/light captures and phone device/history views.
- Native test from the repository root (PowerShell, optional dependency outside the checkout). Use a new empty temporary directory and free loopback port 55479. The [script](../tests/reminder-concurrency.mjs) starts its own cluster, applies the chain to synthetic records, uses two open transactions and shuts it down. Observed two disjoint batches of five; after one commit and one rollback only the five rolled-back rows could be reclaimed. Two concurrent begin-send calls for the same token produced one authorization, one refusal and one persisted attempt with the dispatch marker set.

```powershell
$tmp = Join-Path $env:TEMP "lifeos-reminder-pg"
npm install --prefix $tmp embedded-postgres@17.12.0-beta.19 pg --no-audit --no-fund
node tests/reminder-concurrency.mjs $tmp
```

- Edge checks use the function's Deno configuration and lockfile. [Tests](../supabase/functions/reminders/worker_test.ts) generate ephemeral synthetic keys and execute the handler, real VAPID signing and aes128gcm encryption, 4,096-byte encrypted body, blocked destinations and redirects, bounded payloads, HTTP failure and scheduler authentication checks. Transport is mocked. A deliberate missing-key case emits the fixed failure log. The built browser assets were checked for the service-role, scheduler and private key variable names and worker-only RPC names. None were found.

```powershell
npx deno lint supabase/functions
Push-Location supabase/functions/reminders
npx deno check --frozen index.ts
npx deno test --frozen worker_test.ts
Pop-Location
```

**Production evidence (owner-confirmed).** Cloudflare runs the minute schedule, the Supabase database heartbeat advances and a test notification was received. The test establishes actual delivery for that case. Browser coverage, scheduled category behavior and sustained reliability remain open.

**Outstanding checks (SYS-003).** Follow [the operator guide](REMINDERS.md) on an authorized synthetic staging project. Capture sanitized evidence only, separately for Android Chrome, Windows Chrome and Windows Edge. Record version, build, IST due time, queue and acceptance time, observed display and click result.

1. Confirm migration preservation, actual grants and PostgREST, secret isolation, no private caches or logs, Worker HTTP 404 and Edge rejection of anonymous/wrong-token requests. Remove the staging Cloudflare trigger, allow propagation, demonstrate stale health after ten minutes without success and restore exactly one trigger. Verify two consecutive heartbeat advances.
2. Verify no prompt on open, dismiss/deny, browser settings recovery, grant, register twice, endpoint replacement, reconnect, test and remote removal. Check generic lock-screen copy with the site foregrounded, closed, installed, locked, offline and after reconnect. Compare provider acceptance with observed display. Check battery saver, OS notification settings and focus modes.
3. Test timed and date-only plans and deadlines, lead across midnight, completed and edited tasks, habit retirement/logging and saved reflections including Sunday–Monday. Check overnight deferral, expiry, delayed invocation, concurrent runs, provider revocation and an uncertain response without a duplicate. Use controlled faults in staging.
4. Verify clicks with an open draft, closed app and signed-out session. Confirm no cross-origin navigation. Test logout with two tabs and two devices, clearing only the originating registration; verify another device still works. Rehearse waiting worker upgrades, interrupted saves, network loss, permission loss, key rotation, scheduler disable and rollback. Retain the [Phase 7A gates](#phase-7a-verification).

5. **Long-term reliability:** across multiple days and a weekly boundary, compare scheduled runs with heartbeat gaps, latency, missed or duplicate reminders and indeterminate outcomes. Record the observation period, CPU, concurrency and quota usage. Investigate gaps and compare actual device receipt with provider acceptance.

### Phase 8 local verification

CAR-001, Windows, Node 26.15.1 and headless Chromium. The baseline at `df24bef` passed lint, typecheck, production build, **89 Node + 43 Chromium = 132 tests** and two Deno worker tests. The final run passed lint, standalone typecheck, production build, `git diff --check`, Deno lint and frozen check. **96 Node + 49 Chromium = 145 passed, 0 failed, 0 skipped**, retaining the prior cases and adding seven Node and six browser tests. The two unchanged Deno worker tests also passed. Build and Playwright used an isolated copy without `.env*`, the loopback configuration above and synthetic data only.

- [Node, API and SQL](../tests/career.test.mjs): checked independent applications, dated stage changes, repeated activities, tentative dates, source amendments, unknown versus zero pay, offer and LOI status, checklists, receipt replay and collisions, stale versions, owner isolation, grants, foreign links and private failures. Exercised linked task creation and rollback, deadline protection, plan preservation, archive, restore, unlink and the existing reminder worker's task projection.
- [Populated upgrade](DATABASE.md#phase-8-upgrade-order): applied the forward migration in PGlite to a synthetic Phase 7B database. Compared every pre-existing row in `public`, `auth` and `life_private` before and after, including journal revisions and frozen evidence, receipts, tasks, goals, habits, reminder preferences, subscriptions, occurrences, deliveries and heartbeat. All matched. The first Career snapshot was empty.
- [Chromium](../tests/career.spec.ts): exercised IndexedDB preview, two-tab conflicts with draft retention, keyboard focus and discard, search, archive and restore, linked tasks and agenda deduplication. Mocked cloud reads and writes covered bounded Today results, stale feedback, identical retry and session expiry. [Access tests](../tests/access.spec.ts) checked origin denial and private responses on the built loopback server.
- Set `CAREER_SCREENSHOTS` to an absolute directory outside Git before `npm run e2e`. Reviewed **80 synthetic PNGs**: dark and light at 320, 390, 768 and 1440 CSS px for empty, creation, failed save, overview, pipeline, offer comparison, onboarding checklist, details, activity editor and refresh error. Adjusted narrow offer columns and tablet date wrapping. Phone captures show the viewport; longer pages scroll. The comparison table has its own keyboard-accessible scroll region.

**Pending acceptance:** PGlite uses one connection and a stub identity. On authorized synthetic staging, rehearse backup, migration and recovery, verify real Auth, RLS, RPC grants and PostgREST, and race linked task and Career changes on separate connections. Check response size as histories grow, privacy of logs and caches, IST rollover, cross-device refresh, deadline changes and cancellation through actual reminder delivery. Check keyboard, zoom, touch, TalkBack and installed-app behavior on Android and Windows. Keep an independent alarm for critical deadlines.

### Phase 9B local verification

Windows, Node 26.15.1 and headless Chromium. Baseline `9487975`: lint, typecheck, production build, **96 Node + 49 Chromium = 145** tests passed; two Deno tests and the native two-connection PostgreSQL check also passed. Builds and browser tests run in an isolated copy without `.env*`, using loopback values and synthetic fixtures only.

Final results: lint, standalone typecheck, production build and `git diff --check` passed. **103 Node + 55 Chromium = 158 passed, 0 failed, 0 skipped**, retaining all 145 baseline cases. The two unchanged Deno worker tests and the native two-connection PostgreSQL 17.12 check also passed. Production browser assets contained no FitTrack setting names or upstream path.

- [Node](../tests/fittrack.test.mjs): mocks owner identity and upstream fetch. Checks non-owner/anonymous denial, foreign origin, strict zero-byte request, missing/invalid URL and token formats, exact outbound GET and bearer, and credential non-disclosure. Covers redirects, 401/429/503, network failure, eight-second timeout, schema version, nested required/nullable keys, numeric bounds, calorie-complete inference, zero versus missing, aged weight, rest-day completion, oversized/invalid JSON, reflected token, IST rollover and date mismatch.
- [Chromium](../tests/health.spec.ts): exercises preview isolation, coalesced navigation and refresh, Today independence, explicit retry, IST rollover, incomplete calories, sign-out plus late response ignoring abort, DOM-only browsing storage checks, keyboard navigation, 320/360/390/768/1440 reflow and both themes. [Access checks](../tests/access.spec.ts) include origin rejection and signed-out denial on the built loopback route.
- A separate loopback check used Node fetch with one server response stalled before headers and another stalled after the first byte of JSON. Both returned empty 504 timeout responses after 8.019 seconds.
- Synthetic captures: set `HEALTH_SCREENSHOTS` to an absolute directory outside Git before `npm run e2e`. Generated **60 full-page PNGs** covering dark and light at five widths for loading, connected, missing, failed, disconnected and Today states. Inspected representative contact sheets from both themes and verified overflow, navigation targets and state text across all widths.
- **Separate future checks:** hosted Phase 9B configuration, real credentials, token rotation/revocation, 30-per-minute upstream limits, platform log redaction, actual FitTrack cold-start latency and Android/Windows physical-device keyboard, TalkBack and zoom remain unverified. Never run these with production records in automated tests.

### Phase 9B.1 local verification

Before changing the hook at `99a68c7`, [Playwright](../tests/health.spec.ts) reproduced three failures. After a 429, returning from Goals or reconnecting during the cooldown left Health on “Loading…” after expiry. Staying on Health passed as the control. A simulated client deadline during `response.json()` produced the invalid-summary message.

All four cases now pass. The browser clock advances through a 30-second `Retry-After`. Global refresh during the wait sends no Health request. **Retry Health** becomes available at expiry, another minute passes without polling, and one click makes one successful request. The timeout test also checks malformed JSON, cleared observations and successful retry.

Lint, standalone typecheck, production build and `git diff --check` passed. **103 Node + 59 Chromium = 162 passed**, including all 158 previous tests, with zero failures or skips. Both Deno worker tests passed separately. Build and browser checks used an isolated copy without environment files, synthetic loopback data and mocked responses. Hosted acceptance remains pending.

### Midnight Iris local verification

Baseline `293a9592119bf90eef5cda146c925b73ec35699e` passed lint, typecheck, build, **103 Node + 59 Chromium**, Deno lint, frozen check and two worker tests, native PostgreSQL concurrency and `git diff --check`. Windows, Node 26.15.1, Next 16.5.3. Used isolated copies without environment files, loopback servers, synthetic IndexedDB fixtures and mocked API responses.

The [planner tests](../tests/preview.spec.ts) cover collapsed Today history, reopening, keyboard capture, focus restoration, theme persistence and responsive navigation. [Access tests](../tests/access.spec.ts) check the phone dock and More controls, schedule-aware history reads, unavailable days, retry and session loss. [Habit tests](../tests/habits.spec.ts) check the Monday-first symbols, accessible outcomes, weighted RGB contrast and reduced motion. Continue exercising pagination, draft recovery, frozen reviews, updates, reminders, Career and Health. Habit retirement remains permanent: the [current contract](../lib/habits.ts) accepts define, retire and log.

**Pre-release audit:** `origin/main` at `974884717a60d673d0157bd7a7b765bc15f0a70e` has the same tree as the baseline. Lint, typecheck, production build and whitespace checks passed. **103 Node + 61 Chromium = 164 passed**, zero failed or skipped. The 59 original browser cases remain covered, including the renamed 320px navigation case. The two new weekly history cases cover sparse schedules, a full week across New Year, partial failure, retry, 401 and a late response after 403. Two daily habits shared six additional reads on Sunday. Retrying a single unavailable date originally repeated all six requests; it now issues one. A full refresh still rechecks the week.

A separate loopback check held a weekly response open while capturing a task. A 401 on task save cleared the workspace. After simulated reauthorization, releasing the old response with cancellation disabled left the fresh workspace intact and Cache Storage, IndexedDB, local storage and session storage empty.

Earlier verification of the unchanged backend passed Deno lint, frozen check and both worker tests. Native PostgreSQL 17.12 returned ten distinct claims, recovered only the five rolled back and authorized one of two simultaneous starts.

For visual review, save synthetic images **outside Git** with `LIFEOS_SCREENSHOTS`, `HEALTH_SCREENSHOTS` and `CAREER_SCREENSHOTS` for the browser suite. Compare populated Today, tasks, personal modules, account, Reminders, capture and recovery at 390 × 844 and 1440 × 960 in both themes. Inspect the dock and editor footer while scrolling. Full-page screenshots can draw the fixed dock across the middle of the image.

**Contrast:** the minimum tested solid text pair was 6.38:1 in dark and 5.10:1 in light; the primary action measured 8.16:1 and 6.34:1. Control outlines on the canvas, sidebar, surface and elevated backgrounds measured at least 3.51:1 and 3.74:1 respectively. Check rendered mixed colors, state symbols and focus indicators in addition to the token tests. These results cover specific pairs and flows; accessibility acceptance requires manual testing.

**Reflow and keyboard:** a separate Chromium review of the production build checked 320, 360, 390, 768, 1024, 1440 and 1920 CSS px at 100% and 200% root text size in both themes. No horizontal page overflow was detected. The axe WCAG A/AA rules selected for the 390 and 1440px screens reported no violations. At 200% browser zoom (1422 → 711 CSS px), Today with 1,001 tasks including a 120-character unbroken title, capture, More and Journal fit horizontally. Keyboard traversal checked focus in the editor. Visual review led to fixes for wrapping tablet labels, a clipped editor heading at short heights and date-field sizing.

**Initial local performance, before the pre-release audit:** unthrottled Chromium against separate production builds on loopback. Used the same synthetic Today fixture (14 tasks, four habits, three goals, three applications and a Health response). Open capture, type a title, discard, navigate to All tasks and return. Medians of five runs per width after one warm-up, with fresh browser contexts:

| Width | LCP before → after | CLS before → after | Longest observed interaction event before → after |
| --- | --- | --- | --- |
| 390px | 160 → 172 ms | 0 → 0 | 24 → 24 ms |
| 1440px | 164 → 184 ms | 0 → 0.036 | 32 → 32 ms |

The first 390px load measured 548 → 784 ms. The modest desktop shift appeared as supporting modules loaded. Track this on slower connections. These are short lab samples with synthetic responses; event durations do not establish field INP or production performance.

**Audit measurements:** alternated the baseline and UI production builds over seven pairs of fresh server and Chromium launches per round. In each launch, measured Today at 390px twice and 1440px twice using separate browser contexts. Recorded navigation timing, LCP and layout-shift sources before interaction.

- First mobile LCP medians were 648 → 744 ms in the investigation and 556 → 552 ms in the final comparison. The final first-response medians were 394 → 375 ms. On the second mobile navigation the final LCP medians were 168 → 188 ms. The 236 ms first-load difference did not repeat consistently. Mobile CLS stayed zero.
- Health and Journal moved down about 270px as four scheduled habits loaded. Reserving the heading and a short routine during the initial desktop read reduced median 1440px CLS from 0.036 to 0.016 (baseline 0). The reservation ends on success or failure. With the habit response deliberately delayed, the fix reduced CLS for one, two, four and eight habits. With zero habits it increased CLS from 0.008 to 0.015 as the space collapsed. No habit count is persisted or assumed in the displayed data.

**Final polish · 30–31 December 2026.** The fetched `origin/main` and `ui/midnight-iris` both pointed to `9748847`. The comparison below uses the uncommitted Midnight Iris workspace at the start of polish as its baseline. No production records or credentials were used.

- [Weekly history](../tests/access.spec.ts): switching from Sunday to Saturday in a fully loaded week originally sent seven requests. The selected day now gets one fresh read. Its outcome replaces the old value when moving back. A full refresh still reads all seven dates, a partial retry reads just the failed date, and a delayed 401 from an abandoned week cannot displace the new view. Current 401/403 responses clear the workspace.
- [Mobile Goals](../tests/goals.spec.ts): keyboard disclosure, Tab to search, retained filters, applied indicator and desktop resize. [Planner](../tests/preview.spec.ts): focus group membership under concurrent edits, distinct plan times, missed dates, priority and deadlines. [Health](../tests/health.spec.ts): a rest plan can have a completed recorded session; zero and absent measurements stay distinct.
- PWA review: theme and offline-page styling only. The worker still handles just the exact root GET navigation, uses a generic no-store offline response and leaves API traffic, updates, notifications and Cache Storage behavior unchanged. The schema, migrations, auth, server routes for private data and data contracts match the fetched baseline.
- Compared the generated workers before and after polish. Only the build timestamp differed. The final static assets contained none of the checked FitTrack URL/token variable names, upstream summary path, private key names or reminder claim and dispatch RPC names.
- Date checks in Kolkata, Los Angeles and Auckland covered years 0001 and 9999, leap day, a week crossing New Year, a single-day range and the IST midnight boundary. Native date fields follow browser formatting.

Final local checks: lint, standalone TypeScript, production build, **103 Node (including PGlite), 61 Playwright and 2 Deno tests passed**, zero skipped. Deno lint and frozen check passed. PostgreSQL 17.12 verified ten distinct claims, recovery of only the five rolled back and exactly one authorization for two concurrent starts. During verification, temporary files disappeared from the isolated checkouts. Restored them from the workspace, compared all 108 files in `app`, `tests`, `lib`, `public` and `supabase` with the final test copy and repeated the checks.

The local review package contains 136 synthetic PNGs and an HTML index, both themes at 390 × 844, 768 × 960 and 1440 × 960. It includes separate mobile filters, task and habit histories, review editing, and a completed session on a scheduled rest day. The selected axe-core 4.14.1 WCAG A/AA rules reported no violations on the inspected workspace states. Width checks at 100% and 200% root text size found no horizontal overflow in the tested containers.

**Performance before → after polish.** Seven alternating pairs of fresh production server and Chromium launches on Windows, unthrottled loopback, same synthetic Today fixture as above. Each launch used separate contexts for two mobile then two desktop navigations. Median first 390px LCP was 544 → 540 ms, first response 372 → 366 ms, second navigation LCP 172 → 168 ms, CLS 0 → 0. First 1440px navigation LCP was 180 → 176 ms and CLS 0.0158 → 0.0092. The earlier first-load increase did not reproduce consistently. Small timing differences are within run-to-run variation.

With four habits, Health moved 83px as habits loaded, down from 138px. The 15rem desktop loading reservation favors a populated routine. Separate delayed-response samples for 0, 1, 2, 4 and 8 habits measured CLS of 0.0151 → 0.0189, 0.0105 → 0.0137, 0.0073 → 0.0102, 0.0168 → 0.0123 and 0.0291 → 0.0275 respectively. Shorter lists leave more space to collapse. No habit counts are stored. These are local lab samples only.

**Design approved; release acceptance still open:** actual Android keyboard, safe areas, TalkBack, Windows keyboard and pointer, installation, cross-device behavior, authorized hosted verification and owner release sign-off. Measure the additional Habits list requests on the target connection (up to six daily reads, independent of habit count). Keep staging and production evidence separate.

### CI

[GitHub Actions](../.github/workflows/ci.yml) runs on push and pull request with read-only contents permission, cancelling superseded runs for the same ref. The Ubuntu job uses Node 24 and npm cache, then `npm ci`, typecheck, lint, Node tests, production build, `npx playwright install --with-deps --only-shell chromium` and browser tests. No cloud credentials are configured by the workflow. Its build does not verify production secrets, deployment, OAuth or recovery.

## Regression matrix

“Covered” below describes assertions in source. “Extend” identifies additional checks to make before relying on a broader guarantee.

| Scenario | Covered now | Extend or verify manually |
| --- | --- | --- |
| More than 1,000 tasks | API fixtures: one active among 1,000 completed; 2,001 active with caps 1,000 and 87. | Compare complete ID sets and measure bytes/latency in staging as data grows. |
| Completed history | Microsecond ties, lower caps, malformed cursors, truncation failure, older-page append and deduplication. | Change a completed record during paging; refresh and reconcile latest order. |
| Concurrent edits | PGlite same-version competition, preview two-tab conflict and the REL-001 reopen interleaving. | Repeat across two hosted devices. |
| Duplicate mutations | SQL identical replay, mismatched payload and stale versions; sync reuses IDs only for unchanged retries. | Simulate server commit then lost response; verify one mutation after retry. |
| Out-of-order responses | New reads and saves supersede late data and stale auth failures. Focus bursts and disposal are exercised. | Test backgrounding a phone during a slow save. |
| Expired session or invalid identity | Mocked missing, expired, banned, unconfirmed, wrong provider/email/UUID and lost access. | Verify actual cookie renewal, expiry, sign-out and recovery on HTTPS. |
| Auth service failure | Simulated unavailable, ambiguous and unexpected results; status mapping and private errors. | Exercise controlled upstream interruption in staging, preserving stale authorized state. |
| Owner isolation and missing permissions | PGlite owner-only reads, forbidden non-owner save, anonymous denial and denied direct delete; API gating and permission mapping. | Verify hosted grants, denied direct writes, no private schema exposure and no data in error responses. |
| Failed initial load | Sync and preview show retry without claiming an empty day. | Retry after genuine network recovery. |
| Partial refresh failure | Malformed or failed sync retains prior results and sync time; truncated pages fail explicitly. | Fail only history or a later active page mid-read. Verify no partial replacement or false freshness. |
| Midnight IST, year end, date-only deadlines and missed plans | Fixed-clock unit and browser cases cross 31 December into 1 January. Timed deadline equality and date-only rollover differ. | Exercise resume in another device timezone, leap days and long suspension. |
| Unsaved drafts | Failed preview save retains all fields; conflict keeps the draft; sync treats origin mismatch separately. | Test real expiry during editing. Current access loss or reload clears drafts; define safe behavior in REL-009. |
| Browser storage upgrades | v1 preview records survive v3 upgrade and completed pages load. | Block upgrade from another tab; close it and verify retry without loss. |
| Cross-device synchronization | Local tabs share IndexedDB; controlled sync tests exercise refresh ordering. | Android ↔ Windows: create, edit, complete, reopen, refresh on focus and manually. Check no silent overwrites. |
| Journal privacy, revisions and reviews | Strict contract and review-math unit tests; isolated browser flows for revisions, archive/restore, timeline, optimistic versions, lazy metadata/content export and frozen/refreshed evidence; private no-store API, foreign-origin and signed-out denial; session loss clears private journal content and drafts; Today omits journal text. | Apply the migration in hosted staging; verify owner RLS and function grants, competing review/entry edits, lost-response replay, platform log redaction, restore with revisions/evidence and physical-device privacy. |
| Responsive layouts and accessibility | [Local verification](#phase-1-local-verification) and focused browser assertions for role, label, pressed state, focus, reduced motion settings and viewport changes. | Repeat against [design](DESIGN_SYSTEM.md) on physical Android with TalkBack and Windows with keyboard and zoom. |
| Network interruption | Rejected transport, service failures and failed local storage operations. | Interrupt hosted reads and writes in staging. Confirm stale indication, safe retry and no offline success claim. |

## Change checklists

| Scope | Minimum useful checks |
| --- | --- |
| Documentation only | Inspect sources, paths, anchors, Markdown, status vocabulary, dates, placeholders and secrets. Compare managed instructions with Git. Review `git diff --check`, `git diff` and `git status --short --untracked-files=all`; inspect new files separately. Skip application builds and suites. |
| UI only | Typecheck, lint, relevant browser flows, narrow and wide layouts, keyboard/focus, long text, loading, empty, stale and failure states. Measure affected performance targets. |
| Business logic | Add the regression, exercise boundary inputs and failures, run `npm test`, typecheck and lint. Include browser coverage for user-visible changes. |
| Database migration | Review forward SQL and recovery plan. Apply the full chain to empty and populated synthetic targets. Verify counts, constraints, permissions, RLS, concurrent writes, replay and query plans. Rehearse hosted staging before authorized rollout. |
| Authentication | Test owner, non-owner, anonymous, wrong origin, missing permissions, expiry, provider failure and recovery. Verify redirects, cookie flags, private headers, sign-out and absence of sensitive logs in staging. |
| Production release | Review scoped diff, applicable CI results, migration compatibility, backup and rollback options. Confirm intended origin and configuration privately. Obtain release authorization; run the checks below and record gaps. |

## Hosted acceptance

Use staging for intentional failure injection and destructive scenarios. For an authorized production check, use the [production origin](https://lifeos-beta-azure.vercel.app) and an owner-approved synthetic record. Do not broaden the OAuth audience or change permissions to make a check possible.

1. Signed out, confirm configured `GET /api/tasks` returns 401 with private no-store caching. Sign in as owner; inspect cookie attributes without copying values. Verify refresh, expiry, sign-in recovery and local sign-out. Confirm private content disappears on confirmed access loss.
2. With an already authorized test arrangement, confirm a different identity cannot read or write owner tasks via the app or Supabase. Check RLS and function grants with the appropriate role. If unavailable, record the check as pending; an anonymous 401 alone cannot establish owner isolation.
3. On a physical Android phone and Windows browser compare the same synthetic task after manual refresh and resume. Test one competing edit and verify conflict recovery. Check plan and deadline remain distinct, including date-only display.
4. Record environment, revision, date, platform, sanitized result and unresolved [backlog](BACKLOG.md) IDs. Stop on suspected exposure or loss and follow [security and recovery](SECURITY.md). Hosted checks and the restore rehearsal remain separate from automated test success.
