# Security, privacy and recovery

One Google identity can access one private workspace. Protect against other signed-in accounts, cross-origin writes, stale sessions, shared devices, provider outages and accidental loss. This is a review of repository controls. Live grants, OAuth settings, cookie behavior, backup coverage and recovery still require authorized verification.

## Implemented controls

| Boundary | Enforcement | Important limit |
| --- | --- | --- |
| Google sign-in | [Auth handler](../app/auth/route.ts) starts Supabase Google OAuth. [Callback](../app/auth/callback/route.ts) exchanges a PKCE code, checks access and uses fixed redirect destinations. | Provider configuration and audience live outside Git. A Supabase Auth record alone grants no task access. |
| Application owner | [Authorization](../lib/access.ts) calls `auth.getUser()`, requires confirmed email, `app_metadata.provider === "google"`, case-insensitive `OWNER_EMAIL` match and strictly true `life_owner()` at callback and for task access. | Missing or ambiguous results fail closed. Application email checks are separate from database policy. |
| Database owner | Singleton registration references `auth.users.id`. RLS limits authenticated selects to the registered UUID's own rows. The write function checks UUID, derives ownership and checks versions. | The database knows the UUID; direct RPC does not perform the app's provider, email, origin or Zod checks. Protect privileged roles and verify effective grants. See [database](DATABASE.md). |
| Session | [SSR server client](../lib/server.ts) reads and writes cookies in Route Handlers, including refresh. Cookie options set HttpOnly, SameSite=Lax and Secure for HTTPS origins. Sign-out requests local scope. | Sign-out on one session does not revoke other devices. A failed sign-out shows a warning; verify the result. |
| Request origin | `POST /auth` and the module APIs (`/api/tasks`, `/api/habits`, `/api/goals`, `/api/journal`) require the exact browser `Origin` of the validated HTTP(S) application URL. One root slash is optional. Credentials, malformed URLs, non-root paths, query strings and fragments fail configuration. | The canonical origin governs callback URLs, app redirects and the Secure cookie flag. Host and forwarded-host never supply it. Require HTTPS for deployment. GET still requires authorization for private data. |
| Validation and errors | Zod validates items, changes, cursors and response shapes. Database constraints protect stored values. Handled API failures return empty bodies; auth notices use fixed codes. | Keep provider details out of responses. No assertion is made about hosting or provider logs. |
| Privacy and caching | Handled API and auth responses include private, no-store headers. Cloud reads bypass browser fetch caching. The dynamic root serves a shell; robots metadata discourages indexing. | Robots metadata provides no access control. Visible information remains available on an unlocked device. |

On a current request's 401 or access-denied 403, [sync](../lib/sync.ts) clears private state and retry data; the workspace and draft unmount. An origin-specific task write 403 preserves the existing authorized workspace and reports a blocked save. Service errors retain previously loaded results with a stale warning. The client discovers loss of access on a request; there is no continuous revocation listener. [Error mapping](ARCHITECTURE.md#synchronization-caching-and-failure-handling) and [open checks](BACKLOG.md) cover recovery.

### Installed app and offline privacy

Installation adds a public launcher and worker. `/sw.js` performs no Cache Storage reads, writes or deletions. There are no LifeOS worker caches to retire. Any future cleanup must enumerate only obsolete LifeOS-owned names. Authenticated HTML, API traffic, session cookies, redirects, OAuth callbacks and query strings never become offline content. The exact root navigation fallback is generated from constant text with restrictive CSP and `private, no-store`. A first visit without an active worker may show the browser's own network error.

An offline window can still display previously authorized data. It cannot detect server-side revocation until a request reaches the server. Lock the device when away. Confirmed local logout clears pending changes, results and open editors and signals other listening same-origin tabs without identifiers or content. Failed logout is unconfirmed: stay on the device and retry online. Suspended windows must recheck on resume. The worker cannot sign in, deliver mutations or convert a cloud session to IndexedDB preview. Verify actual device behavior using [synthetic staging](TESTING.md#phase-7a-verification).

### Habits

`POST /api/habits` applies the same configured origin, confirmed Google owner, registered UUID, private no-store and session-loss policy to reads and writes. Names, descriptions, values, corrections and request IDs travel in bodies. Exclude them from diagnostics, analytics, screenshots and URLs. Use synthetic preview data only. Verify platform request and SQL logging settings before deployment. Receipts and correction history contain sensitive historical values; retention review remains open.

All four tables enforce owner-specific SELECT RLS. Public, anonymous and authenticated direct writes are revoked. `habit_day` uses invoker rights. Only authenticated users get execute grants; `save_habit` checks the owner before privileged writes, uses a fixed empty search path, derives ownership from the session and never accepts an owner argument. Check actual hosted privileges, schema exposure and function owner in staging. Include all four tables and both RPCs in backup and recovery. Remap composite owner keys consistently if identity recovery requires it.

### Goals

`POST /api/goals` verifies exact configured origin, verified Google owner and registered UUID before processing private JSON. Both reads and changes use private no-store responses, validated payloads and empty error bodies. Never log requests, receipts, statements, notes, goal details or source titles. Access denial unmounts all private state and dialogs; origin failures retain the authorized draft. Preview storage is separate, persistent, unauthenticated and for synthetic data only.

All five goal tables grant authenticated SELECT under owner RLS. Anonymous access and direct writes are revoked. `goal_snapshot()` uses invoker permissions. `save_goal` has an empty search path, checks `life_owner()` and derives ownership from `auth.uid()`. Composite foreign keys include that owner on both sides of each link. Include the five tables, task index, functions and private receipts in backup, identity recovery and grant checks. Hosted permissions, body logging and recovery require verification; receipt retention remains REL-002.

### Journal and reviews

`POST /api/journal` verifies exact configured origin, verified Google owner and registered UUID before accepting private JSON. Reads and writes use the same private no-store responses, validated request shapes and empty error bodies. List search terms, filters, cursors, entry writing, revisions and review queries travel in request bodies, never URLs. Never log journal text, titles, moods, search terms, review prompts, evidence snapshots, export queries or receipts. Access denial unmounts the workspace and open editor. Preview storage `lifeos-journal` is separate, persistent, unauthenticated and for synthetic data only.

Both journal tables grant authenticated SELECT under owner RLS and revoke anonymous/authenticated direct writes. `review_evidence` and `read_journal` use invoker rights; `save_journal` is definer with an empty search path, checks `life_owner()` and derives ownership from `auth.uid()`. Composite ownership enforces revisions. There is no permanent delete; archive and restore are versioned flags. Verify hosted grants, schema exposure, body logging and backup coverage.

Journal content does not enter Today summaries, task review evidence or any external AI request. Review evidence contains task aggregates (no task titles) and the habit/goal source details required for private review. Metadata export excludes entry text, reflection writing and evidence; content inclusion is opt-in chosen in the form, fetched only when Prepare export is submitted, and stale results are hidden when options change. Download is generated locally in the browser. Receipts and revision snapshots retain private historical content indefinitely until a retention policy is defined (REL-002).

### Operational requirements

- Keep the OAuth audience narrow, allow only required redirects and disable unused providers. Verify the exact Google identity before registering its UUID. See [setup](../README.md#google-oauth-and-owner-registration). Never open access to diagnose login problems.
- Use an isolated Supabase project, OAuth configuration and synthetic records for development/staging. Restrict production variables to production. A configured dev server can access whichever project it is given. The unauthenticated IndexedDB preview persists in that browser; keep personal data out of it.
- Keep environment files, backups, SQL output, provider credentials and personal screenshots out of Git, tickets and agent prompts. Use a password manager and protected platform settings. The app needs a publishable key; never substitute an elevated key. Protect provider dashboards and GitHub with strong account security.
- Avoid logging cookies, authorization headers, redirect query strings, OAuth codes, tokens, request bodies, task titles, journal text, search terms, review writing, evidence snapshots, email addresses or receipt payloads. Review platform log and error-reporting settings. Prefer operation, status, duration and opaque correlation IDs. Redact evidence before sharing.
- If exposure is suspected, contain it first: restrict affected access, revoke compromised sessions/grants, rotate affected secrets at the provider, update authorized environments, verify denial and recovery, and record impact without copying leaked material. Do not erase production data to resolve an incident.

## Planned privacy controls

LifeOS stores tasks, dated focus selections, activity, habits, goals, journal entries, review snapshots and private mutation receipts. Treat descriptions, categories, search terms, journal text, mood, review writing, evidence and historical entries as private. Search uses request bodies and parameterized database arguments. Do not log these inputs. Apply owner RLS and verify effective grants for all public tables in each environment. Journal privacy and export controls are implemented above; the following remaining categories require explicit design before expansion:

| Category | Minimum safe handling |
| --- | --- |
| Health | Read only authorized FitTrack summaries. Keep source ownership and consent visible. Avoid raw health logs, lock-screen detail and diagnostic claims. |
| Finance | Minimize imported identifiers and statement retention; mask account references. Never collect banking passwords, PINs or OTPs. Restrict exports and avoid external analysis by default. |
| Journal expansion (future letters, media) | Preserve owner-only access and revision history. Review reveal dates, upload validation, retention and export inclusion before enabling. Keep content excluded from external AI, shared indexes, prompts, push previews and automatic summaries unless specifically authorized. |
| Email | Require separate Gmail consent. Process the smallest relevant subset, keep provenance and minimize stored bodies. Treat messages and attachments as untrusted; review uncertain actions. |
| Career documents | Restrict resumes, offers, identity and verification material to owner-authorized access. Prefer references over copies; limit downloads, retention and link lifetimes. |

**Connected accounts:** keep future refresh tokens encrypted with keys held separately, server-only, scoped per provider and environment. Never place them in client-readable tables, local storage, telemetry or exports. Disconnection must stop jobs and cached access, revoke provider grants where supported, remove secrets, explain retained history and allow safe reauthorization. Track failures to revoke. Google login and Calendar/Gmail grants must be independently manageable.

**AI:** default to no external processing of sensitive records. Require appropriate authorization, provider terms, per-module controls, minimization and review of retention policies before sending content. Keep authorization and calculations deterministic. Documents, messages and model outputs are untrusted data. Limit available actions, validate proposed changes and require owner confirmation for consequential operations. [Integrations](INTEGRATIONS.md) and [automation rules](AUTOMATIONS.md) define expected behavior.

**Portability:** the journal provides a scoped export that defaults to metadata and requires explicit content selection and submit; whole-owner export remains planned. Require fresh authorization for sensitive exports, provide versioned structured files with IDs, links, dates, zones and readable metadata, exclude secrets and internal replay payloads, protect temporary downloads and expire them. Check completeness and counts with synthetic round trips. A user export serves a different purpose from disaster recovery.

## Backup and recovery

**Proposed operating practice; no verified production backup or restore is recorded here.** Check current [Supabase backup and retention options](https://supabase.com/docs/guides/platform/backups) and confirm exactly what is included. Set the tolerable loss window with the owner. Start with a weekly independent encrypted backup and another before schema or data changes, increasing frequency if a week of loss is unacceptable. Agree a retention window and storage budget before retaining personal data.

1. **Capture.** Use supported export tooling from a trusted environment. Cover tasks, task activity and sequence, daily focus, habits and history, goals and evidence, journal entries and revisions, private registration and revision, receipts, functions, grants, policies and migration history. Inventory Auth identity recovery separately, including the UUID and provider mapping; verify what a database dump omits. Account separately for any future file storage.
2. **Protect.** Encrypt before off-site storage. Keep a copy independent of the repository, deployment and Supabase project, with restricted access and recovery keys stored separately. Record creation time, scope, integrity check and last known good copy. Keep previous good copies until the replacement is verified.
3. **Rehearse.** Practice with synthetic data first. For a separately authorized real restore, use a private isolated target with outbound integrations and jobs disabled. Never use production personal data in automated tests. Verify decryption and restore using compatible tooling. Never overwrite the source project.
4. **Reconcile identity.** Preserve the original Auth UUID if possible. If it must change, plan and review a consistent transactional remapping of `life_private.owner.uid` and `owner_id` in tasks, task activity, daily focus, habits, goals, journal entries, revisions and receipts to a verified identity. A registration-only change strands existing rows.
5. **Verify.** Compare counts, IDs, versions, plans, deadlines, completion timestamps, journal revisions, evidence capture times and receipts. Check policies, grants, owner sign-in, non-owner denial and a synthetic write/replay. Record date, recovery duration, recoverable point and result without personal values. Securely retire temporary copies after review.
6. **Recover deliberately.** On loss, stop affected writes, preserve evidence, identify the latest valid copy and rehearse the restore before an explicitly authorized cutover. Validate access again afterward. Keep a fallback copy until accepted. If verification fails, retain the previous good backup and alert the owner.

Initial recommendation: repeat an isolated rehearsal quarterly and after material schema or identity changes. Track independent recovery in REL-005, receipt retention in REL-002 and export in REL-007 in the [backlog](BACKLOG.md).
