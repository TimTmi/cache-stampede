import { config } from './config.js';
import { fetchItemFromDb } from './db.js';
import { getL1, setL1 } from './l1.js';
import { metrics } from './metrics.js';
import { getL2Item, setL2Item } from './redis.js';

export async function getItem(id) {
  const l1Hit = getL1(id);
  if (l1Hit !== null) {
    metrics.l1Hits += 1;
    return { id: l1Hit.id, payload: l1Hit.payload, source: 'l1' };
  }

  const l2Raw = await getL2Item(id);
  if (l2Raw !== null) {
    const item = JSON.parse(l2Raw);
    setL1(id, item, config.l1TtlMs);
    metrics.l2Hits += 1;
    return { id: item.id, payload: item.payload, source: 'l2' };
  }

  if (config.refillLock === 0) {
    const item = await fetchItemFromDb(id);
    if (item === null) {
      return null;
    }
    await setL2Item(id, JSON.stringify(item), config.l2TtlMs);
    setL1(id, item, config.l1TtlMs);
    metrics.dbQueries += 1;
    return { id: item.id, payload: item.payload, source: 'db' };
  }

  const err = new Error('REFILL_LOCK=1 is not implemented yet (scheduled for Wed Dec 2)');
  err.statusCode = 501;
  throw err;
}
