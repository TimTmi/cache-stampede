// One burst = one simulated hot-key expiry (contract §7).
import { APP_PORTS, CONCURRENCY, HOT_ID, COLD_RETRIES } from './config.js';

const SOURCES = new Set(['l1', 'l2', 'l2-wait', 'db', 'db-timeout']);
const appName = (i) => `app${i + 1}`;
const onAll = (fn) => Promise.all(APP_PORTS.map(fn));

// Steps 1–2: expire the hot key in both tiers, then prove it is gone everywhere.
async function expireAndCheck(client, backend) {
  await onAll((port) => client.json(port, 'POST', `/admin/evict/${HOT_ID}`, 204));
  await backend.expireL2(HOT_ID);
  const states = await onAll((port) => client.json(port, 'GET', `/admin/state/${HOT_ID}`));
  const inL1 = states.map((s) => s.inL1);
  const inL2 = await backend.l2Exists(HOT_ID);
  return { cold: inL1.every((v) => v === false) && !inL2, inL1, inL2 };
}

// Step 4: CONCURRENCY requests released together, round-robin over the instances.
async function fire(client) {
  let open;
  const gate = new Promise((r) => { open = r; });
  client.resetPeak();
  const tasks = Array.from({ length: CONCURRENCY }, async (_, i) => {
    const port = APP_PORTS[i % APP_PORTS.length];
    await gate;
    try {
      const res = await client.request(port, 'GET', `/item/${HOT_ID}`);
      const src = res.headers['x-cache-source'];
      if (res.status === 200 && SOURCES.has(src)) return { ms: res.ms, source: src };
      return { ms: res.ms, source: null, error: `HTTP ${res.status} source=${src}: ${res.body.slice(0, 200)}` };
    } catch (err) {
      return { ms: null, source: null, error: `${err.code ?? ''} ${err.message}`.trim() };
    }
  });
  open();
  const results = await Promise.all(tasks);
  return { results, peakInFlight: client.peakInFlight };
}

// Runs one measured (or warm-up) burst and returns its JSONL record.
// A failed cold check is written via `log` as its own line and the burst is retried;
// after COLD_RETRIES failures the run is aborted, so a burst is never measured warm.
export async function runBurst({ client, backend, run, mode, burst, warmup, log }) {
  for (let attempt = 1; ; attempt++) {
    const check = await expireAndCheck(client, backend);
    if (check.cold) break;
    log({ run, mode, burst, warmup, attempt, coldCheck: false, inL1: check.inL1, inL2: check.inL2 });
    if (attempt >= COLD_RETRIES) throw new Error(`run ${run} burst ${burst}: cold check failed ${attempt} times`);
  }

  await onAll((port) => client.json(port, 'POST', '/admin/reset-metrics', 204));
  const pgBefore = await backend.dbCalls();

  const { results, peakInFlight } = await fire(client);

  const metricsList = await onAll((port) => client.json(port, 'GET', '/metrics'));
  const dbQueriesPg = (await backend.dbCalls()) - pgBefore;
  const metrics = Object.fromEntries(metricsList.map((m, i) => [appName(i), m]));
  const dbQueriesApp = metricsList.reduce((sum, m) => sum + m.dbQueries + m.dbTimeoutQueries, 0);
  const errors = results.flatMap((r, i) => (r.error ? [{ i, error: r.error }] : []));

  const record = {
    run, mode, burst, warmup,
    coldCheck: true,
    peakInFlight,
    dbQueriesPg,
    dbQueriesApp,
    countMismatch: dbQueriesPg !== dbQueriesApp,
    failed: errors.length,
    latenciesMs: results.map((r) => r.ms),
    sources: results.map((r) => r.source),
    metrics,
  };
  if (errors.length) record.errors = errors;
  log(record);
  return record;
}
