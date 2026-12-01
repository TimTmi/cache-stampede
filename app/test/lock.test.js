import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createItemService } from '../src/service.js';

function createFakeL1() {
  const map = new Map();
  return {
    get(id) {
      const entry = map.get(id);
      if (!entry || Date.now() >= entry.expiresAt) {
        map.delete(id);
        return null;
      }
      return entry.value;
    },
    set(id, value, ttlMs) {
      map.set(id, { value, expiresAt: Date.now() + ttlMs });
    },
    has(id) {
      return this.get(id) !== null;
    },
  };
}

function createFakeRedis() {
  const values = new Map();
  const locks = new Map();

  return {
    locks,
    values,
    async getL2Item(id) {
      const entry = values.get(id);
      if (!entry || Date.now() >= entry.expiresAt) {
        values.delete(id);
        return null;
      }
      return entry.raw;
    },
    async setL2Item(id, raw, ttlMs) {
      values.set(id, { raw, expiresAt: Date.now() + ttlMs });
    },
    async acquireLock(id, token, ttlMs) {
      const existing = locks.get(id);
      if (existing && Date.now() < existing.expiresAt) {
        return false;
      }
      locks.set(id, { token, expiresAt: Date.now() + ttlMs });
      return true;
    },
    // Mirrors the Lua compare-and-delete script in app/src/redis.js.
    async releaseLock(id, token) {
      const existing = locks.get(id);
      if (existing && existing.token === token) {
        locks.delete(id);
        return 1;
      }
      return 0;
    },
  };
}

function createFreshMetrics() {
  return {
    l1Hits: 0,
    l2Hits: 0,
    l2WaitHits: 0,
    dbQueries: 0,
    dbTimeoutQueries: 0,
    lockAcquired: 0,
    lockWaits: 0,
    lockTimeouts: 0,
    poolWaitPeak: 0,
  };
}

const baseConfig = {
  instance: 'test-app',
  refillLock: 1,
  l1TtlMs: 60000,
  l2TtlMs: 60000,
  lockTtlMs: 2000,
  pollMs: 5,
  waitMaxMs: 500,
};

test('2 concurrent refills under REFILL_LOCK=1 run exactly 1 DB query', async () => {
  const redis = createFakeRedis();
  const l1A = createFakeL1();
  const l1B = createFakeL1();
  const metrics = createFreshMetrics();
  let dbCalls = 0;

  const db = {
    async fetchItemFromDb(id) {
      dbCalls += 1;
      await delay(30);
      return { id, payload: `payload-${id}` };
    },
  };

  // Two separate instances sharing L2 Redis, with independent L1 caches.
  const getItemA = createItemService({ config: baseConfig, l1: l1A, metrics, db, redis });
  const getItemB = createItemService({ config: baseConfig, l1: l1B, metrics, db, redis });

  const [resA, resB] = await Promise.all([getItemA(42), getItemB(42)]);

  assert.equal(dbCalls, 1);
  assert.deepEqual([resA.source, resB.source].sort(), ['db', 'l2-wait']);
  assert.equal(resA.payload, 'payload-42');
  assert.equal(resB.payload, 'payload-42');
  assert.equal(metrics.dbQueries, 1);
  assert.equal(metrics.dbTimeoutQueries, 0);
  assert.equal(metrics.lockAcquired, 1);
  assert.equal(metrics.lockWaits, 1);
  assert.equal(metrics.l2WaitHits, 1);
  assert.equal(metrics.lockTimeouts, 0);
  assert.equal(redis.locks.has(42), false, 'lock must be released after refill');
  assert.equal(l1A.has(42), true);
  assert.equal(l1B.has(42), true);
});

test('20 concurrent refills across instances still produce 1 DB query', async () => {
  const redis = createFakeRedis();
  const metrics = createFreshMetrics();
  let dbCalls = 0;

  const db = {
    async fetchItemFromDb(id) {
      dbCalls += 1;
      await delay(30);
      return { id, payload: `payload-${id}` };
    },
  };

  const services = Array.from({ length: 20 }, () =>
    createItemService({ config: baseConfig, l1: createFakeL1(), metrics, db, redis }),
  );
  const results = await Promise.all(services.map((fn) => fn(42)));

  assert.equal(dbCalls, 1);
  assert.equal(results.filter((r) => r.source === 'db').length, 1);
  assert.equal(results.filter((r) => r.source === 'l2-wait').length, 19);
  assert.equal(metrics.dbQueries, 1);
  assert.equal(metrics.l2WaitHits, 19);
  assert.equal(metrics.lockTimeouts, 0);
  assert.equal(redis.locks.has(42), false);
});

test('double-check after lock acquisition avoids a duplicate DB query', async () => {
  const redis = createFakeRedis();
  const metrics = createFreshMetrics();
  let dbCalls = 0;

  // Simulate L2 missing on initial GET, then being populated right as the lock is acquired.
  let getCount = 0;
  const wrappedRedis = {
    ...redis,
    async getL2Item(id) {
      getCount += 1;
      if (getCount === 1) return null;
      return JSON.stringify({ id, payload: 'already-filled' });
    },
  };

  const db = {
    async fetchItemFromDb() {
      dbCalls += 1;
      return { id: 42, payload: 'should-not-run' };
    },
  };

  const getItem = createItemService({ config: baseConfig, l1: createFakeL1(), metrics, db, redis: wrappedRedis });
  const res = await getItem(42);

  assert.equal(dbCalls, 0);
  assert.equal(res.source, 'l2');
  assert.equal(res.payload, 'already-filled');
  assert.equal(metrics.lockAcquired, 1);
  assert.equal(metrics.l2Hits, 1);
  assert.equal(metrics.dbQueries, 0);
  assert.equal(redis.locks.has(42), false, 'lock must be released on double-check hit');
});

test('waiter falls back to DB with db-timeout when WAIT_MAX_MS expires', async () => {
  const redis = createFakeRedis();
  const metrics = createFreshMetrics();
  let dbCalls = 0;

  // Pre-hold the lock from another slow owner that never populates L2 within waitMaxMs.
  await redis.acquireLock(42, 'other-holder', 5000);

  const db = {
    async fetchItemFromDb(id) {
      dbCalls += 1;
      return { id, payload: `fallback-${id}` };
    },
  };

  const shortWaitConfig = { ...baseConfig, pollMs: 5, waitMaxMs: 25 };
  const getItem = createItemService({ config: shortWaitConfig, l1: createFakeL1(), metrics, db, redis });
  const res = await getItem(42);

  assert.equal(dbCalls, 1);
  assert.equal(res.source, 'db-timeout');
  assert.equal(res.payload, 'fallback-42');
  assert.equal(metrics.lockWaits, 1);
  assert.equal(metrics.lockTimeouts, 1);
  assert.equal(metrics.dbTimeoutQueries, 1);
  assert.equal(metrics.dbQueries, 0);
  assert.equal(redis.locks.get(42)?.token, 'other-holder', 'fallback must not touch another holder lock');
});

test('lock is released in finally when DB throws, and compare-and-delete protects newer tokens', async () => {
  const redis = createFakeRedis();
  const metrics = createFreshMetrics();

  const failingDb = {
    async fetchItemFromDb() {
      throw new Error('simulated DB failure');
    },
  };

  const getItem = createItemService({
    config: baseConfig,
    l1: createFakeL1(),
    metrics,
    db: failingDb,
    redis,
    generateToken: () => 'tok-1',
  });

  await assert.rejects(() => getItem(42), /simulated DB failure/);
  assert.equal(redis.locks.has(42), false, 'lock must be released even when DB fails');

  // Verify token mismatch does not delete another holder's lock.
  await redis.acquireLock(42, 'tok-new', 5000);
  const deleted = await redis.releaseLock(42, 'tok-old');
  assert.equal(deleted, 0);
  assert.equal(redis.locks.get(42)?.token, 'tok-new');
});
