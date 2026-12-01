import { test } from 'node:test';
import assert from 'node:assert/strict';
import { percentile, p95, burstP95, median, spread, tierShares } from './stats.js';

const oneTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

test('p95 of 1..200 is the 190th value (nearest rank)', () => {
  assert.equal(p95(oneTo(200)), 190);
});

test('p95 does not depend on input order and does not mutate it', () => {
  const v = oneTo(200).reverse();
  const copy = [...v];
  assert.equal(p95(v), 190);
  assert.deepEqual(v, copy);
});

test('p95 of 1..20 is 19; of 1..10 is 10', () => {
  assert.equal(p95(oneTo(20)), 19);
  assert.equal(p95(oneTo(10)), 10);
});

test('percentile edge ranks', () => {
  assert.equal(percentile([5, 1, 3], 100), 5);
  assert.equal(percentile([5, 1, 3], 1), 1);
  assert.equal(percentile([7], 95), 7);
  assert.throws(() => percentile([1], 0));
  assert.throws(() => percentile([1], 101));
});

test('median, odd and even n', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([9]), 9);
});

test('spread over 10 runs', () => {
  assert.deepEqual(spread([10, 1, 9, 2, 8, 3, 7, 4, 6, 5]), {
    n: 10, median: 5.5, min: 1, max: 10, q1: 3, q3: 8,
  });
});

test('bad input throws instead of producing NaN', () => {
  assert.throws(() => median([]));
  assert.throws(() => p95([1, NaN]));
  assert.throws(() => p95([1, null]));
  assert.throws(() => spread([1, '2']));
});

test('burstP95: a failed request counts as infinitely slow, even if it answered fast', () => {
  const ms = oneTo(200);
  const ok = Array(200).fill('db');
  assert.equal(burstP95(ms, ok), 190);

  // The 10 fastest requests fail (fast HTTP 500s): p95 moves up, never down.
  const tenFastFails = ok.map((s, i) => (i < 10 ? null : s));
  assert.equal(burstP95(ms, tenFastFails), 200);

  // 11 failures (> 5% of 200): p95 is Infinity.
  const elevenFails = ok.map((s, i) => (i < 11 ? null : s));
  assert.equal(burstP95(ms, elevenFails), Infinity);

  // A network error has no latency at all (ms null); it still counts.
  const netErr = [...ms]; netErr[199] = null;
  assert.equal(burstP95(netErr, ok.map((s, i) => (i === 199 ? null : s))), 190);

  assert.throws(() => burstP95([1, 2], ['db']));
});

test('tierShares groups l2-wait with l2 and db-timeout with db', () => {
  const sources = [
    ...Array(100).fill('l1'), ...Array(50).fill('l2'), ...Array(30).fill('l2-wait'),
    ...Array(15).fill('db'), ...Array(3).fill('db-timeout'), null, null,
  ];
  const { counts, shares } = tierShares(sources);
  assert.deepEqual(counts, { l1: 100, l2: 50, 'l2-wait': 30, db: 15, 'db-timeout': 3, failed: 2 });
  assert.deepEqual(shares, { l1: 0.5, l2: 0.4, db: 0.09, failed: 0.01 });
});

test('tierShares rejects an unknown source', () => {
  assert.throws(() => tierShares(['l1', 'l3']));
});
