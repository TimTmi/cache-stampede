import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { config as defaultConfig } from './config.js';
import { fetchItemFromDb } from './db.js';
import { getL1, setL1 } from './l1.js';
import { metrics as defaultMetrics } from './metrics.js';
import { acquireLock, getL2Item, releaseLock, setL2Item } from './redis.js';

export function createItemService({
  config = defaultConfig,
  l1 = { get: getL1, set: setL1 },
  metrics = defaultMetrics,
  db = { fetchItemFromDb },
  redis = { getL2Item, setL2Item, acquireLock, releaseLock },
  generateToken = randomUUID,
  sleep = delay,
  now = () => performance.now(),
} = {}) {
  return async function getItem(id) {
    const l1Hit = l1.get(id);
    if (l1Hit !== null) {
      metrics.l1Hits += 1;
      return { id: l1Hit.id, payload: l1Hit.payload, source: 'l1' };
    }

    const l2Raw = await redis.getL2Item(id);
    if (l2Raw !== null) {
      const item = JSON.parse(l2Raw);
      l1.set(id, item, config.l1TtlMs);
      metrics.l2Hits += 1;
      return { id: item.id, payload: item.payload, source: 'l2' };
    }

    if (config.refillLock === 0) {
      const item = await db.fetchItemFromDb(id);
      if (item === null) {
        return null;
      }
      await redis.setL2Item(id, JSON.stringify(item), config.l2TtlMs);
      l1.set(id, item, config.l1TtlMs);
      metrics.dbQueries += 1;
      return { id: item.id, payload: item.payload, source: 'db' };
    }

    // REFILL_LOCK=1 (contract §4)
    const token = generateToken();
    const acquired = await redis.acquireLock(id, token, config.lockTtlMs);

    if (acquired) {
      metrics.lockAcquired += 1;
      let item = null;
      let fromL2 = false;
      try {
        // Double-check L2 after acquiring the lock to avoid a duplicate DB refill
        // if a previous holder just populated L2 and released the lock.
        const doubleCheckRaw = await redis.getL2Item(id);
        if (doubleCheckRaw !== null) {
          item = JSON.parse(doubleCheckRaw);
          fromL2 = true;
        } else {
          item = await db.fetchItemFromDb(id);
          if (item !== null) {
            await redis.setL2Item(id, JSON.stringify(item), config.l2TtlMs);
          }
        }
      } finally {
        try {
          await redis.releaseLock(id, token);
        } catch (err) {
          console.error(`[${config.instance}] Failed to release lock for item:${id}:`, err.message);
        }
      }

      if (item === null) {
        metrics.lockAcquired -= 1;
        return null;
      }

      l1.set(id, item, config.l1TtlMs);
      if (fromL2) {
        metrics.l2Hits += 1;
        return { id: item.id, payload: item.payload, source: 'l2' };
      }
      metrics.dbQueries += 1;
      return { id: item.id, payload: item.payload, source: 'db' };
    }

    // Did not acquire lock: poll L2 every POLL_MS until filled or WAIT_MAX_MS elapses.
    metrics.lockWaits += 1;
    const deadline = now() + config.waitMaxMs;

    while (true) {
      const remaining = deadline - now();
      if (remaining <= 0) {
        break;
      }
      await sleep(Math.min(config.pollMs, remaining));
      const polledRaw = await redis.getL2Item(id);
      if (polledRaw !== null) {
        const item = JSON.parse(polledRaw);
        l1.set(id, item, config.l1TtlMs);
        metrics.l2WaitHits += 1;
        return { id: item.id, payload: item.payload, source: 'l2-wait' };
      }
    }

    // Wait timed out: fall back to PostgreSQL.
    metrics.lockTimeouts += 1;
    const item = await db.fetchItemFromDb(id);
    if (item === null) {
      return null;
    }
    await redis.setL2Item(id, JSON.stringify(item), config.l2TtlMs);
    l1.set(id, item, config.l1TtlMs);
    metrics.dbTimeoutQueries += 1;
    return { id: item.id, payload: item.payload, source: 'db-timeout' };
  };
}

export const getItem = createItemService();
