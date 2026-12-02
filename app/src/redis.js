import { createClient } from 'redis';
import { config } from './config.js';

// Contract §4: single-instance compare-and-delete lock release script from Redis docs.
export const RELEASE_LOCK_LUA =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export const redisClient = createClient({
  url: config.redisUrl,
});

redisClient.on('error', (err) => {
  console.error(`[${config.instance}] Redis client error:`, err.message);
});

export async function connectRedis() {
  if (!redisClient.isOpen) {
    await redisClient.connect();
  }
}

export async function getL2Item(id) {
  return redisClient.get(`item:${id}`);
}

export async function setL2Item(id, serializedValue, ttlMs) {
  await redisClient.set(`item:${id}`, serializedValue, {
    expiration: { type: 'PX', value: ttlMs },
  });
}

export async function acquireLock(id, token, ttlMs) {
  const result = await redisClient.set(`lock:item:${id}`, token, {
    condition: 'NX',
    expiration: { type: 'PX', value: ttlMs },
  });
  return result === 'OK';
}

export async function releaseLock(id, token) {
  return redisClient.eval(RELEASE_LOCK_LUA, {
    keys: [`lock:item:${id}`],
    arguments: [token],
  });
}

export async function checkRedisHealth() {
  const pong = await redisClient.ping();
  if (pong !== 'PONG') {
    throw new Error(`Unexpected Redis PING response: ${pong}`);
  }
}

export async function closeRedis() {
  if (redisClient.isOpen) {
    await redisClient.close();
  }
}
