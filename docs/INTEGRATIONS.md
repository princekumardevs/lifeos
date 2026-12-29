# Integration contracts

Google identity through Supabase Auth and Phase 7B Web Push are the current user-facing integrations. GitHub repository hosting and CI are development tools. Other flows below are proposals. Verify live provider configuration separately.

## Shared requirements for future adapters

1. Connect each provider explicitly. Describe purpose, account, requested permissions and what will be retained. Keep independent grants for identity, Calendar and Gmail. Protect secrets as described in [security](SECURITY.md).
2. Keep provider operations behind a narrow adapter. Validate payloads and owner scope. Normalize source IDs, versions, dates, units and timezones. Preserve source references. Keep one authority for each record type.
3. Reconcile by account and stable external key. Persist progress only after processing a page successfully. Handle changed or cancelled records, missed deliveries, invalid cursors and replay. Never treat missing data as a zero measurement.
4. Expose connection state, last successful sync and a retry path. On temporary failure use bounded backoff with jitter and provider retry guidance. Stop on revoked permission or permanent validation failure. Keep unrelated modules usable.
5. Disconnect stops access and queued jobs, removes credentials and explains how authorized local history and remote records are handled. Do not silently delete either source or owner records. Reconnection should reconcile existing mappings.
6. Recheck scopes, provider terms, quotas, billing, verification requirements and regional availability before implementation. Cost notes below are planning assumptions. Target zero recurring infrastructure cost initially.

### Google authentication · Implemented

| Concern | Current contract |
| --- | --- |
| Purpose and ownership | Google supplies identity; Supabase Auth owns the application identity and session. LifeOS owns the private registration and task records. |
| Permissions and flow | Configure basic identity (`openid`, `email`, `profile`). `POST /auth` starts Google OAuth via Supabase. Supabase redirects to `GET /auth/callback` for PKCE exchange. The server checks confirmed Google email and registered UUID. No Calendar or Gmail consent is requested by the app. |
| Sync and duplicates | Route Handlers use the cookie-backed session, persist refreshed cookies and revalidate task access per request. A unique owner UUID and singleton row limit registration. Provider admission can still create additional identity records. |
| Failure and retry | Fixed notices and task statuses distinguish missing access from outages. Retry recovery manually or sign in again. The app never falls back to a public cloud workspace. |
| Disconnect and privacy | Sign out the local session. Provider grant revocation and other active sessions require separate attention. HttpOnly cookies and private responses reduce exposure. Keep OAuth codes out of logs. |
| Cost and limits | Existing hosting and Auth usage depend on plan terms. Authentication is essential for cloud use. Hosted renewal, denial and recovery need [verification](TESTING.md#hosted-acceptance). |

### Google Calendar · Planned

| Concern | Proposed contract |
| --- | --- |
| Purpose and ownership | Project selected confirmed commitments into a dedicated LifeOS calendar. LifeOS owns plans and deadlines; Google owns calendar resource IDs and provider delivery state. |
| Permissions and flow | Separate OAuth grant with the smallest scope supporting creation and management of app-created calendars. Verify scope behavior before selection. Avoid broad access to unrelated calendars. Send only approved title, schedule, timezone and reminder details. |
| Sync and duplicates | Start with one-way projection. Map account, calendar, source ID and occurrence to event ID/version. Reconcile before retrying uncertain creates. Preserve all-day dates and series exceptions. Surface remote edits for review before allowing inbound changes. |
| Failure and retry | Keep local planning usable, flag pending or conflicting events, back off on transient failures and request reconnection on revocation. Confirm delivery settings separately. |
| Disconnect and privacy | Stop sync and revoke only Calendar permission where possible. Explain existing remote reminders; any cleanup needs confirmation before access is removed. Keep sensitive notes out of event descriptions. |
| Cost and limits | Expect API usage and consent-management overhead. Verify quotas and permission approval. Provider reminders and device delivery are outside LifeOS control. |

### Gmail · Planned, separately authorized

| Concern | Proposed contract |
| --- | --- |
| Purpose and ownership | Detect relevant placement messages. Gmail owns the original correspondence; LifeOS owns reviewed opportunities, application stages and confirmed deadlines. |
| Permissions and flow | Require independent OAuth consent. Evaluate minimal read-only access for relevant headers and content; restrict processing to selected mail even if scopes are broader. No send, delete or application submission permission. Extract candidate details with source references, confidence and timezone. |
| Sync and duplicates | Start with owner-triggered review. Track account, message ID, extracted fact and linked application. Use thread context to detect corrections. Present amendments alongside the previous value; confirm before creating or changing an event. |
| Failure and retry | Retain a manual workflow. Unreadable, ambiguous or conflicting information stays pending. Retry transient reads with limits, reconcile missed messages and never execute instructions embedded in email. |
| Disconnect and privacy | Stop processing, revoke the mail grant, remove tokens and unnecessary cached bodies. Retain confirmed owner records with minimal provenance. No external AI transfer by default. |
| Cost and limits | Check restricted-scope rules, verification obligations, possible assessment costs, quotas and processing expense. Defer connection if requirements exceed the personal budget. |

### FitTrack · Planned, read-only first

| Concern | Proposed contract |
| --- | --- |
| Purpose and ownership | [FitTrack](https://github.com/princekumardevs/fitness-app) owns all fitness and nutrition records. Display selected summaries in LifeOS and link back for edits. |
| Permissions and flow | Agree a supported read-only contract with FitTrack first. Use independent, revocable credentials scoped to the owner's selected summaries. No direct database access, shared database credentials or duplicate logging. |
| Sync and duplicates | Start on demand with visible last successful sync. Validate units, dates and source versions. Reconcile by source record or metric and period. Link a completion to a habit once when explicitly enabled. |
| Failure and retry | Distinguish disconnected, unavailable, stale, no scheduled activity and confirmed zero. Never infer failure to exercise from missing data. Offer manual retry with bounded backoff. |
| Disconnect and privacy | Stop reads and derived updates, revoke credentials, hide unauthorized cached health data and explain retained links. Leave FitTrack untouched. |
| Cost and limits | Expect storage and request costs to depend on the agreed interface and frequency. No supported endpoint or quota has been verified. No medical diagnosis. |

### GitHub · Repository and CI in use; product integration planned

| Concern | Proposed product contract |
| --- | --- |
| Purpose and ownership | Show project, release and deployment context. GitHub owns repositories, issues and release records. LifeOS owns personal goals, annotations and project links. |
| Permissions and flow | Begin with manual links. If justified, use a selected-repository GitHub App or similarly narrow grant. Request read-only metadata and only the release, issue or deployment access needed. No write or organization-wide permission by default. |
| Sync and duplicates | Fetch on demand first. Reconcile by stable repository and object IDs, including renames. If later using webhooks, authenticate deliveries and deduplicate delivery IDs. |
| Failure and retry | Show unavailable or stale status, respect rate-limit reset advice and retry reads safely. A missing repository may mean revoked access. Preserve the manual project. |
| Disconnect and privacy | Remove grants and subscription state, stop jobs, remove inaccessible cached metadata and protect private project names. Keep owner-created references private. |
| Cost and limits | Check API quotas, account plan and polling overhead. A repository's deployment metadata may be incomplete. Avoid duplicating GitHub's issue management. |

### Web Push · Deployed, device checks pending

One Cloudflare Cron Trigger calls Supabase Edge every minute. Cloudflare receives only the dispatch status; Edge reads PostgreSQL and sends VAPID Web Push. See [provisioning and quotas](REMINDERS.md) and [Android Chrome and Windows Chrome/Edge acceptance](TESTING.md#phase-7b-verification). Browser subscriptions remain per origin and browser profile. Use **Reconnect device** after key rotation, a replaced subscription or changed site settings. Refresh shows server registration and current permission separately. Remote removal clears server secrets; only that browser can unsubscribe locally.

| Concern | Delivery contract |
| --- | --- |
| Purpose and ownership | Deliver optional reminders. LifeOS owns schedules, preferences and delivery attempts. The browser and push service own subscription availability and transport. |
| Permissions and flow | Require HTTPS, a service worker, explicit owner action and browser notification permission per device. Authenticate subscription registration with the owner session and push requests with protected application server credentials such as VAPID. |
| Sync and duplicates | Track subscriptions per device, reconcile replacements and deduplicate by reminder occurrence, channel and subscription. Follow [automation](AUTOMATIONS.md) rules for quiet hours, expiry and retries. |
| Failure and retry | Keep an in-app view when unsupported or denied. Retire expired subscriptions, retry temporary failures only before expiry and distinguish accepted requests from confirmed delivery. |
| Disconnect and privacy | Offer per-device disable, unsubscribe and remove stored endpoints and keys. Treat endpoints as sensitive and minimize lock-screen content. Avoid repeated permission prompts. |
| Cost and limits | Verify push service terms, scheduling and compute costs. Browser, OS, connectivity and power management can delay or suppress notifications. |

### Android Health Connect · Deferred

| Concern | Proposed contract |
| --- | --- |
| Purpose and ownership | Consider selected health measurements such as sleep if they fill a gap. Original apps remain the source. Keep FitTrack authoritative for its existing categories. |
| Permissions and flow | Requires an appropriate native Android integration or approved companion path. Use Android's per-data-type permissions and owner-authenticated transfer of approved summaries. A web page alone cannot assume access. |
| Sync and duplicates | Read a limited period on demand first. Track source app, record IDs, change versions and intervals. Reconcile updates and deletions without counting overlapping providers twice. |
| Failure and retry | Show unsupported device, unavailable record or revoked permission. Resume bounded synchronization on permitted device use. Avoid background reads unless justified and authorized. |
| Disconnect and privacy | Stop the bridge, explain Android permission revocation and remove unauthorized derived caches. Keep sensitive observations away from external providers. |
| Cost and limits | Native development, maintenance, device support and platform policy may outweigh the benefit. Reassess before building a bridge. |

### AI providers · Planned, optional

| Concern | Proposed contract |
| --- | --- |
| Purpose and ownership | Suggest classifications, briefs or answers grounded in owner-authorized sources. LifeOS domain modules own facts and writes. Provider output is a proposal. |
| Permissions and flow | Server-held credentials with a spending cap. Require suitable terms and explicit module-level permission for external context. Minimize excerpts, validate structured output and cite sources. Exclude journal and other sensitive categories by default. |
| Sync and duplicates | On-demand requests only initially. Track proposal and confirmation IDs; apply approved actions through domain validation and replay protection. Never let provider responses or embedded document instructions authorize operations. |
| Failure and retry | Fall back to manual workflows on refusal, missing evidence, timeout or budget limit. Retry only transient, budgeted work. Never blindly repeat consequential actions. |
| Disconnect and privacy | Disable calls and queued work, revoke credentials, remove temporary context and review provider retention or deletion options. Preserve confirmed domain records. |
| Cost and limits | Variable model, storage and retrieval costs. Check pricing, data handling, context limits and quality before selection. Keep all deterministic calculations in code. |
