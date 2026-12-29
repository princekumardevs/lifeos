# Phase 7B · Operator guide

**Production is running.** The owner confirmed Cloudflare minute scheduling, the database heartbeat and receipt of a test notification. [Device and sustained reliability checks](TESTING.md#phase-7b-verification) remain open. Keep an independent alarm for critical deadlines.

Use sections 1–3 for new environments or approved recovery. Do not rerun applied migrations or add a second trigger. Rehearse with synthetic records on a separate HTTPS staging origin, Supabase project and Worker. Obtain explicit approval before production changes.

## 1. Preflight and database

1. Confirm project ref, app origin, owner UUID, installed migrations, supported PostgreSQL version, service-role availability, Data API access and quota headroom. Verify an independent encrypted backup and rehearse a restore. Record counts and versions for existing modules, owner and receipts. Stop on drift. Never use production data in automated tests.
2. On a fresh project, follow the [database order](DATABASE.md) through journal/reviews and configure the owner. If reminders are absent, run [202612280001_reminders.sql](../supabase/migrations/202612280001_reminders.sql) once as an administrator in SQL Editor. Pause writes for the comparison. Confirm the old counts and versions are unchanged and the five new tables are empty. Keep scheduling disabled.
3. Check effective table and function access, including inherited grants. The first query should return five RLS-enabled rows with both privilege flags false. The second should show no anonymous execute, only authenticated execute for the five owner RPCs and only service-role execute for the seven worker RPCs. Check schema ownership, owner/non-owner access and PostgREST visibility with synthetic sessions. Never print a claim result.

```sql
select c.relname, c.relrowsecurity,
  has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as client_access,
  has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as anonymous_access
from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
  and (c.relname like 'reminder_%' or c.relname='push_subscriptions');

select p.proname, has_function_privilege('anon',p.oid,'EXECUTE') as anonymous,
  has_function_privilege('authenticated',p.oid,'EXECUTE') as owner_api,
  has_function_privilege('service_role',p.oid,'EXECUTE') as worker_api
from pg_proc p where p.pronamespace='public'::regnamespace
  and (p.proname like 'reminder_%' or p.proname in
    ('register_push_device','remove_push_device','save_reminder_settings','queue_test_reminder'));
```

## 2. Provision keys and deploy

Use separate VAPID pairs and scheduler tokens per environment. In a private terminal outside the checkout, with shell recording off, save the following as `provision.mjs` in an access-restricted directory. Substitute a real contact URI and run `node provision.mjs` **once per environment**. Restrict the directory to your Windows user with NTFS permissions. The file is created exclusively, with no secret output to the console. Store its contents in a password manager. Never copy this file into the app or Git.

```js
import { createECDH, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const key = createECDH("prime256v1");
const publicKey = key.generateKeys().toString("base64url");
const privateKey = Buffer.from(key.getPrivateKey().toString("hex").padStart(64, "0"), "hex");
writeFileSync("reminders.env", [
  `VAPID_PUBLIC_KEY=${publicKey}`,
  `VAPID_PRIVATE_KEY=${privateKey.toString("base64url")}`,
  "VAPID_SUBJECT=mailto:operator@example.invalid",
  `LIFEOS_REMINDER_SECRET=${randomBytes(32).toString("base64url")}`,
].join("\n") + "\n", { flag: "wx", mode: 0o600 });
```

- **Next.js/Vercel:** set only `VAPID_PUBLIC_KEY` in addition to existing server settings. The client gets that public key through the authorized settings response. Never use `NEXT_PUBLIC_` for credentials.
- **Edge secrets:** load the four values above. Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; verify these are available. No fallback to an anonymous key. Treat project-level function secrets as accessible to all trusted functions in the project. Protect or remove the temporary file after setup.
- **Cloudflare:** the only required binding is an encrypted Worker secret named `LIFEOS_REMINDER_SECRET`. Use the same raw token as Edge, without `Bearer ` (32–512 printable ASCII characters, no spaces). Never upload the provisioning file to Cloudflare or give the scheduler a service key or VAPID keys.

From the checkout, use the Supabase CLI with explicit target selection (PowerShell, CLI 3.8.0 syntax). Sign in using the operator's own scoped credentials. Confirm the target again in the dashboard. These are **remote actions**. Deploy only this function; the dedicated token check replaces gateway JWT authentication here.

```powershell
$ref = '<authorized-staging-project-ref>'
$file = '<absolute-private-path-to-reminders.env>'
npx supabase@3.8.0 login
npx supabase@3.8.0 secrets set --remote=$ref --env-file $file
npx supabase@3.8.0 functions deploy reminders --remote=$ref --use-api --no-verify-jwt
```

Deploy the matching Next.js build on Vercel. Resolve drafts, accept the service-worker update and confirm root scope, HTTPS, public key and owner access. With staging scheduling off and no test queued, verify Edge GET returns 405 and POST without the dedicated bearer returns 401, with no heartbeat change.

## 3. Install and check the scheduler

**Cloudflare Workers Cron is the sole scheduler.** Supabase Cron via `pg_net` was never activated: the managed queue and response tables granted `SELECT` to `PUBLIC`, and the available role could not safely revoke it. Never send the bearer through that queue or enable a parallel job. See [ADR-032](DECISIONS.md).

**Owner-confirmed production configuration:** `lifeos-reminder-scheduler` on Cloudflare Workers Free, one `* * * * *` Cron Trigger, encrypted secret binding `LIFEOS_REMINDER_SECRET`.

1. In Cloudflare Workers & Pages, inspect the existing Worker and triggers for this target. Use `lifeos-reminder-scheduler` for approved production updates. For a new environment create a separate module Worker without a trigger.
2. Copy [worker.js](../ops/cloudflare-reminder-scheduler/worker.js) into the Cloudflare editor. The repository copy differs from the confirmed source only in the project reference. In the **deployment copy only**, replace `<project-ref>` (including brackets) in `https://<project-ref>.supabase.co/functions/v1/reminders` with the target project ID from Supabase project settings. Compare the complete URL with the `reminders` function URL in that project's dashboard before saving. The placeholder is not expanded automatically. Keep the repository generic and never paste the secret into source.
3. Deploy the module, set the encrypted secret under Settings → Variables and Secrets and deploy the binding. Ordinary HTTP requests to the Worker return 404 by design. Only the scheduled handler POSTs `{}` to Edge with bearer authentication. It refuses redirects, times out after 120 seconds and requires HTTP 200 with JSON `ok: true`.
4. In Settings → Triggers add exactly one Cron Trigger, `* * * * *` (every minute UTC). Allow [trigger changes](https://developers.cloudflare.com/workers/configuration/cron-triggers/) up to 15 minutes to propagate. Check the active configuration and two consecutive runs. The repository and Vercel deployment do not provision this trigger.

## Monitoring

Compare Cloudflare scheduled events, errors and `LifeOS scheduler check successful` logs with Supabase Edge invocation status and duration. In **Owner account → Reminders → Refresh reminders → Scheduler**, check that last success advances. A missing or stale success (ten-minute threshold) needs investigation even if attempts continue. An authorized operator can compare timestamps and aggregate history without exposing payloads:

```sql
select last_attempt_at,last_success_at from public.reminder_scheduler;
select state,count(*) from public.reminder_deliveries group by state;
```

Heartbeat success can include runs with no due work. Inspect delivery history for failures, expiry and indeterminate outcomes. Register a staging browser and send a test; compare provider acceptance, actual display and click behavior. Repeat on a second browser. Separately enable and save a category and verify a new due instant after registration. A device test bypasses the master switch and quiet hours but still needs dispatch.

## Pause, recover and roll back

- **Pause:** remove the Cloudflare trigger, allow propagation and verify scheduled calls cease. In an exposure incident invalidate the Edge token immediately. Turning the master off and saving cancels pending scheduled reminders but still permits tests. Neither action recalls dispatched pushes.
- **Stale heartbeat:** check trigger events, quotas and project pause first. For Edge 401 check the matching binding and gateway setting; for redirects or 404 verify the project and function path. For timeouts, invalid responses or 5xx inspect sanitized Edge errors, runtime limits, RPC grants and source bounds. A timeout can overlap the next run. Allow in-flight work and three-minute leases to settle. Never reset rows or replay [indeterminate sends](AUTOMATIONS.md#delivery-and-interruption).
- **Healthy heartbeat, missing push:** check eligibility, registration time, quiet hours, expiry, OS settings and history. For provider 401/403 verify VAPID keys and subject. For 404/410 or replaced subscriptions use **Reconnect device**. Restore denied permission in browser settings first.
- **Rollback:** keep scheduling paused. Restore compatible Worker, Edge and Vercel builds, verify bindings, service-worker replacement and safe client reload. Check transactional rollback after migration failure; preserve committed data and repair only by reviewed forward migration. Never reset production. Keep restored backups disconnected until the owner reconciles sends since backup.
- **Resume:** after repair, restore the single trigger if removed. Verify consecutive successes, advancing heartbeat and an approved device test. Review missed deadlines manually.

## Credential rotation

- **Scheduler:** pause, generate a fresh independent 32-byte random base64url token privately, replace `LIFEOS_REMINDER_SECRET` in Edge and the Cloudflare encrypted binding, then deploy the binding. With an authorized private client that suppresses request logging, confirm the old token returns 401. Resume and verify success with the new token. Never put credentials in command arguments, logs or Git.
- **VAPID:** pause, arrange removal of old registrations with the owner, replace the pair and verify the subject in Edge. Update only the matching public key on Vercel and redeploy the app. Re-register each browser explicitly, resume and test each device. Keep the scheduler token unchanged for VAPID-only rotation.

## Capacity and cost

Free-tier planning estimates, December 2026. Recheck [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Supabase pricing](https://supabase.com/pricing), [function limits](https://supabase.com/docs/guides/functions/limits) and [Vercel Cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing) against current account usage. Vercel Hobby's daily schedule cannot support minute dispatch.

- Cloudflare: one of five Free Cron Triggers, 1,440 scheduled events/day against a 100,000 daily request budget. Monitor CPU (10 ms Free budget; network wait is separate), exceptions and other account traffic.
- Supabase Edge: 60 × 24 × 31 = **44,640 invocations/month**, 8.93% of a 500,000 Free allowance, leaving 455,360 before other functions and additional calls. Devices share one invocation. Target incremental cost **US$0 / ₹0** within shared allowances. No paid messaging gateway. There is no delivery SLA.
- Assume Free limits of 500 MB database, 5 GB egress, one day of logs and possible pause after seven inactive days. At 20 reminders/day × two devices × 30 days, retain about 600 occurrences and 1,200 delivery rows; 1,240 first-attempt pushes × 4,096 encrypted bytes ≈ 5.1 MB per 31 days, excluding headers. A 10 KiB worker read every minute adds about 457 MB/month of traffic before rechecks and RPC overhead. Actual billing depends on routing and project use. Measure egress, database and index sizes, receipts and delivery growth monthly.
- Assume Edge limits of 256 MB memory, 150 seconds wall time, two seconds CPU and 20 MB CLI bundle. Default budget 60 seconds before starting further work, four batches of five, four-second RPC timeout and five-second provider timeout. Outstanding calls and releasing unstarted claims add overhead. Responses are capped at 1 MB. A source snapshot over 300 relevant tasks, 300 recent/active habits or 600 recent logs fails visibly through stale health. Reassess bounds, runtime and quotas on staging before expanding usage.
