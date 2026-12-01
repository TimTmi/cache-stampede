import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, toJson, toMarkdown } from './summary.js';

const zero = { l1Hits: 0, l2Hits: 0, l2WaitHits: 0, dbQueries: 0, dbTimeoutQueries: 0, lockAcquired: 0, lockWaits: 0, lockTimeouts: 0, poolWaitPeak: 0 };

// A 200-request burst: `db` requests from the DB at `ms`, the rest from L2 (lock: `l2-wait`) at `ms`.
function burst({ run, mode, burst, warmup = false, db, ms, failed = 0 }) {
  const sources = Array.from({ length: 200 }, (_, i) =>
    i < failed ? null : i < failed + db ? 'db' : mode === 'lock' ? 'l2-wait' : 'l2');
  const metrics = { app1: { ...zero, lockAcquired: mode === 'lock' ? 1 : 0, lockWaits: mode === 'lock' ? 199 : 0, poolWaitPeak: 40 }, app2: zero, app3: zero, app4: zero };
  return {
    run, mode, burst, warmup, coldCheck: true, peakInFlight: 200,
    dbQueriesPg: db, dbQueriesApp: db, countMismatch: false, failed,
    latenciesMs: Array(200).fill(ms), sources, metrics,
  };
}
const config = (instance, refillLock) => ({ instance, refillLock, l1TtlMs: 60000, queryCostMs: 50, pgPoolSize: 10 });
const metaRun = (run, mode, finished = true) => ({
  run, mode, file: `run-0${run}-${mode}.jsonl`, finishedAt: finished ? 'x' : null,
  configs: Object.fromEntries(['app1', 'app2', 'app3', 'app4'].map((a) => [a, config(a, mode === 'lock' ? 1 : 0)])),
});
const meta = (runs) => ({ status: 'complete', git: {}, machine: {}, harness: { BURSTS: 2, WARMUP_BURSTS: 1, CONCURRENCY: 200 }, runs });

// 2 pairs. Baseline runs: 200 queries at 250/260 ms. Lock runs: 1 query at 300/330 ms.
const lines = [
  burst({ run: 1, mode: 'baseline', burst: 1, warmup: true, db: 150, ms: 999 }),
  burst({ run: 1, mode: 'baseline', burst: 2, db: 200, ms: 250 }),
  burst({ run: 1, mode: 'baseline', burst: 3, db: 200, ms: 250 }),
  burst({ run: 2, mode: 'lock', burst: 1, warmup: true, db: 5, ms: 999 }),
  burst({ run: 2, mode: 'lock', burst: 2, db: 1, ms: 300 }),
  burst({ run: 2, mode: 'lock', burst: 3, db: 1, ms: 300 }),
  { run: 3, mode: 'baseline', burst: 2, warmup: false, attempt: 1, coldCheck: false, inL1: [true, false, false, false], inL2: false },
  burst({ run: 3, mode: 'baseline', burst: 2, db: 200, ms: 260 }),
  burst({ run: 3, mode: 'baseline', burst: 3, db: 200, ms: 260 }),
  burst({ run: 4, mode: 'lock', burst: 2, db: 1, ms: 330 }),
  burst({ run: 4, mode: 'lock', burst: 3, db: 1, ms: 330 }),
];
const full = meta([metaRun(1, 'baseline'), metaRun(2, 'lock'), metaRun(3, 'baseline'), metaRun(4, 'lock')]);

test('per-mode medians leave out warm-up bursts and failed cold checks', () => {
  const s = summarize(full, lines);
  assert.deepEqual(s.modes.baseline.dbQueries, { n: 2, median: 200, min: 200, max: 200, q1: 200, q3: 200 });
  assert.equal(s.modes.baseline.p95Ms.median, 255);
  assert.equal(s.modes.lock.dbQueries.median, 1);
  assert.equal(s.modes.lock.l2Share.median, 199 / 200);
  assert.equal(s.modes.lock.l2WaitCount.median, 199);
  assert.equal(s.modes.lock.lockWaits.median, 199);
  assert.equal(s.checks.coldCheckFailures, 1);
  assert.equal(s.checks.measuredBursts, 8);
  assert.equal(s.checks.configsDifferOnlyInMode, true);
});

test('paired deltas use ABAB neighbours', () => {
  const s = summarize(full, lines);
  assert.deepEqual(s.paired.perPair.map((p) => p.runs), [[1, 2], [3, 4]]);
  assert.deepEqual(s.paired.perPair.map((p) => p.p95AddedMs), [50, 70]);
  assert.equal(s.paired.p95AddedMs.median, 60);
  assert.equal(s.paired.p95AddedMs.min, 50);
  assert.equal(s.paired.queriesSaved.median, 199);
});

test('an unfinished run is left out and reported', () => {
  const s = summarize(meta([metaRun(1, 'baseline'), metaRun(2, 'lock'), metaRun(3, 'baseline'), metaRun(4, 'lock', false)]), lines);
  assert.deepEqual(s.checks.runsExcluded, [4]);
  assert.equal(s.modes.lock.runs, 1);
  assert.equal(s.paired.pairs, 1);
});

test('more than 5% failed requests: p95 is ∞ and the p95 delta is not computed', () => {
  const bad = lines.map((l) => (l.run === 2 && !l.warmup ? burst({ ...l, db: 1, ms: 300, failed: 11 }) : l));
  const s = summarize(full, bad);
  assert.equal(s.modes.lock.p95Ms.max, Infinity);
  assert.equal(s.modes.lock.failedTotal, 22);
  assert.equal(s.paired.p95AddedMs, null);
  assert.match(toJson(s), /"Infinity"/);
  assert.match(toMarkdown(s, 'x'), /not computed/);
  assert.match(toMarkdown(s, 'x'), /Warning:\*\* 0 baseline and 22 lock requests failed/);
});

test('a run whose config differs in anything but REFILL_LOCK is flagged', () => {
  const m = structuredClone(full);
  m.runs[2].configs.app3.pgPoolSize = 20;
  assert.equal(summarize(m, lines).checks.configsDifferOnlyInMode, false);
  m.runs[2].configs.app3.pgPoolSize = 10;
  m.runs[1].configs.app1.refillLock = 0;
  assert.equal(summarize(m, lines).checks.configsDifferOnlyInMode, false);
});

test('markdown shows the headline numbers', () => {
  const md = toMarkdown(summarize(full, lines), 'results/x');
  assert.match(md, /Queries saved per expiry: \*\*199 \[199, 199\]\*\*/);
  assert.match(md, /p95 added by the lock: \*\*\+60 \[\+50, \+70\] ms\*\*/);
  assert.doesNotMatch(md, /Warning/);
});
