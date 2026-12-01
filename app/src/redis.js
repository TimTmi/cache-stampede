import { createClient } from 'redis';
import { config } from './config.js';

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
  await redisClient.set(`item:${id}`, serializedValue, { PX: ttlMs });
}

export async function checkRedisHealth() {
  const pong = await redisClient.ping();
  if (pong !== 'PONG') {
    throw new Error(`Unexpected Redis PING response: ${pong}`);
  }
}

export async function closeRedis() {
  if (redisClient.isOpen) {
    await redisClient.quit();
  }
}
