// Optional native PostgreSQL verification: install embedded-postgres in a temp
// directory, then run this file with the absolute path of that directory.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { device, id, seed } from "./reminder-fixture.mjs";

const temp = resolve(process.argv[2]);
const require = createRequire(join(temp, "package.json"));
const { default: EmbeddedPostgres } = await import(pathToFileURL(require.resolve("embedded-postgres")));
const cluster = new EmbeddedPostgres({
  databaseDir: join(temp, id()), user: "postgres", password: id(), port: 55479,
  persistent: false, postgresFlags: ["-h", "127.0.0.1"], onLog: () => {},
});
await cluster.initialise();
await cluster.start();
const a = cluster.getPgClient(), b = cluster.getPgClient();
try {
  await Promise.all([a.connect(), b.connect()]);
  const { register, queue } = await seed({ exec: q => a.query(q), query: (q, p) => a.query(q, p) });
  const target = await device();
  await register(target);
  for (let n = 0; n < 10; n++) await queue(target.id);
  const claim = async client => (await client.query("select reminder_claim(5) as batch")).rows[0].batch;
  await Promise.all([a, b].map(client => client.query("set statement_timeout='3s'; set role service_role; begin")));
  const batches = await Promise.all([claim(a), claim(b)]);
  assert.deepEqual(batches.map(batch => batch.length), [5, 5]);
  assert.equal(new Set(batches.flat().map(row => row.deliveryId)).size, 10);
  await a.query("commit");
  await b.query("rollback");
  const recovered = await claim(a);
  assert.deepEqual(new Set(recovered.map(row => row.deliveryId)), new Set(batches[1].map(row => row.deliveryId)));
  assert.deepEqual(await claim(b), []);
  const row = recovered[0];
  const begin = async client => (await client.query("select reminder_begin_send($1,$2,$3) as started",
    [row.deliveryId, row.claimToken, row.deviceUpdatedAt])).rows[0].started;
  assert.deepEqual((await Promise.all([begin(a), begin(b)])).sort(), [false, true]);
  await a.query("reset role");
  const marker = await a.query("select attempt_count,dispatch_started from reminder_deliveries where id=$1",
    [row.deliveryId]);
  assert.deepEqual(marker.rows, [{ attempt_count: 1, dispatch_started: true }]);
  console.log("PostgreSQL", (await a.query("show server_version")).rows[0].server_version,
    "two connections, 10 distinct claims; only 5 rolled-back claims recovered; one of two starts authorized");
} finally {
  await Promise.all([a.end(), b.end()]);
  await cluster.stop();
}
