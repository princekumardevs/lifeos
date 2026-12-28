# Phase 7B · Operator guide

**Local implementation, hosted acceptance pending.** No job, hosted migration, function, secret or provider is enabled by installing the source. Rehearse on a separate authorized HTTPS staging origin and Supabase project using synthetic records. Obtain explicit approval before each production change. Keep an independent alarm for critical deadlines.

## 1. Preflight and database

1. Confirm project ref, app origin, owner UUID, installed migrations, supported PostgreSQL version, service-role availability, Data API access and quota headroom. Verify an independent encrypted backup and rehearse a restore. Record counts and versions for existing modules, owner and receipts. Stop on drift. Never use production data in automated tests.
2. On a fresh project, follow the [database order](DATABASE.md) through journal/reviews and configure the owner. With Phase 6/7A already installed, run **only** [202612280001_reminders.sql](../supabase/migrations/202612280001_reminders.sql) once as an administrator in SQL Editor. Pause writes for the comparison. Confirm the old counts and versions are unchanged and the five new tables are empty. Keep scheduling disabled.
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
- **Vault:** in the dashboard create `lifeos_reminder_url` with the exact `https://<project-ref>.supabase.co/functions/v1/reminders` address, and `lifeos_reminder_secret` with the same raw value as `LIFEOS_REMINDER_SECRET`, without `Bearer `. Keep values out of SQL history, command arguments and job definitions. Never use a service key as the scheduler token.

From the checkout, use the Supabase CLI with explicit target selection (PowerShell, CLI 3.8.0 syntax). Sign in using the operator's own scoped credentials. Confirm the target again in the dashboard. These are **remote actions**. Deploy only this function; the dedicated token check replaces gateway JWT authentication here.

```powershell
$ref = '<authorized-staging-project-ref>'
$file = '<absolute-private-path-to-reminders.env>'
npx supabase@3.8.0 login
npx supabase@3.8.0 secrets set --remote=$ref --env-file $file
npx supabase@3.8.0 functions deploy reminders --remote=$ref --use-api --no-verify-jwt
```

Deploy the matching Next.js build through the normal approved release process. Resolve drafts, accept the service-worker update and confirm root scope, HTTPS, public key and owner access. Keep the master switch off. With no test queued, verify GET returns 405 and POST without the dedicated bearer returns 401, with no heartbeat change. Check that the gateway forwards the custom authorization header. A successful authorized POST returns `{"ok":true}` and updates the heartbeat. Use the inner `select net.http_post(...)` below once for that smoke check, after replacing the project ref. The returned HTTP request ID only confirms queuing.

## 3. Install and check the scheduler

Enable Supabase Cron (`pg_cron`), `pg_net` and Vault in the approved environment. Check `cron`, `net` and `vault` schema grants, extension versions and execution as a trusted operator. Deny application roles access to Vault, `net.http_request_queue`, HTTP responses, job edits and privileged SQL. Stop if the decrypted header can be read by an untrusted role. Check the URL has no redirect and matches this project. The job reads Vault at execution time. Never log request headers or use SQL that prints decrypted secrets.

Check `select jobid, active, schedule from cron.job where jobname='lifeos-reminders';` first. Create exactly one job **after approval**, replacing the URL comparison with the real staging ref:

```sql
select cron.schedule('lifeos-reminders', '* * * * *', $job$
  select net.http_post(
    url := u.decrypted_secret,
    headers := jsonb_build_object('Content-Type','application/json',
                                  'Authorization','Bearer ' || s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 100000
  )
  from vault.decrypted_secrets u cross join vault.decrypted_secrets s
  where u.name='lifeos_reminder_url' and s.name='lifeos_reminder_secret'
    and u.decrypted_secret='https://<project-ref>.supabase.co/functions/v1/reminders'
    and length(s.decrypted_secret) between 32 and 512;
$job$);
```

Check two or more consecutive runs and compare Cron start times with **Reminders → Refresh reminders → Scheduler**. Cron success alone means SQL ran. The async HTTP response, successful database heartbeat and actual provider acceptance are separate signals. Use only sanitized fields:

```sql
select d.start_time,d.end_time,d.status
from cron.job_run_details d join cron.job j using(jobid)
where j.jobname='lifeos-reminders' order by d.start_time desc limit 10;
select last_attempt_at,last_success_at from public.reminder_scheduler;
select state,count(*) from public.reminder_deliveries group by state;
-- For the single smoke request, replace 123 with its returned request ID.
select status_code,timed_out from net._http_response where id=123;
```

Register one staging browser, send a test and compare provider acceptance with actual display and click behavior. Add a second browser. Complete the [physical checklist](TESTING.md#phase-7b-verification) before production. Enable categories deliberately and save. Wait for a new due instant after registration. Repeat acceptance for the approved production release using non-sensitive test reminders.

## Pause, recover and roll back

- Turn the master off and save to cancel pending scheduled reminders. Explicit device tests still work. For a hard stop, disable the job as its owner:

```sql
select cron.alter_job(jobid, active := false) from cron.job where jobname='lifeos-reminders';
-- To resume after verification, use active := true on the same job.
-- To retire the job instead:
-- select cron.unschedule('lifeos-reminders');
```

- Check active state, drain queued requests and monitor the last heartbeat. A disabled job cannot recall accepted pushes. In an incident, also rotate the scheduler token, disable the function or revoke affected subscriptions. Wait through the three-minute lease before assessing interrupted work.
- For stale health, check project pause, quotas, Cron status, Vault names and URL, pg_net timeouts, gateway authentication, deployment, environment and RPC grants. A ten-minute gap raises the health warning. Inspect only sanitized status codes. After fixing the cause, run one controlled invocation, check heartbeat, then resume. Do not reset delivery rows or replay indeterminate pushes. Review missed deadlines manually.
- For provider 401/403, check the VAPID pair and subject. For 404/410 or replaced subscriptions, use **Reconnect device**. Permission denied requires a browser settings change. If rotating VAPID, pause scheduling, remove old registrations, update both environments, deploy and explicitly register each browser again. Rotate scheduler credentials by pausing, updating both Vault and Edge, verifying the old token fails and the new one succeeds, then resuming.
- If migration fails, verify transactional rollback. If it committed, retain all data. Disable Cron, revoke registrations as appropriate, restore the last compatible function and app build or roll back to `37598e8` with delivery disabled. Verify the previous service worker replaces the current one, old clients reload safely and all prior modules work. Repair schema with a reviewed forward migration. Never reset the hosted database. Keep restored backups disconnected from scheduling until the owner checks for sends after the backup timestamp.

## Capacity and cost

Planning assumptions, December 2026. Confirm [Supabase pricing](https://supabase.com/pricing), [function limits](https://supabase.com/docs/guides/functions/limits), [Cron](https://supabase.com/docs/guides/cron), [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Vault](https://supabase.com/docs/guides/database/vault) and [Vercel Cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing) before enabling. Vercel Hobby's daily schedule cannot support minute dispatch.

- One job × 60 × 24 × 31 = **44,640 invocations/month**, 8.93% of a 500,000 Free allowance, leaving 455,360 before other functions, retries and manual calls. Devices share one invocation. Target incremental cost **US$0 / ₹0** within shared allowances. No paid messaging gateway. There is no delivery SLA.
- Assume Free limits of 500 MB database, 5 GB egress, one day of logs and possible pause after seven inactive days. At 20 reminders/day × two devices × 30 days, retain about 600 occurrences and 1,200 delivery rows; 1,240 first-attempt pushes × 4,096 encrypted bytes ≈ 5.1 MB per 31 days, excluding headers. A 10 KiB worker read every minute adds about 457 MB/month of traffic before rechecks and RPC overhead. Actual billing depends on routing and project use. Measure egress, database and index sizes, receipts, Cron run history and queue growth monthly. Plan approved retention for extension logs separately; heartbeat cleanup covers only reminder data.
- Assume Edge limits of 256 MB memory, 150 seconds wall time, two seconds CPU and 20 MB CLI bundle. Default budget 60 seconds before starting further work, four batches of five, four-second RPC timeout and five-second provider timeout. Outstanding calls and releasing unstarted claims add overhead. Responses are capped at 1 MB. A source snapshot over 300 relevant tasks, 300 recent/active habits or 600 recent logs fails visibly through stale health. Reassess bounds, runtime and quotas on staging before expanding usage.
