function parseIntEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid integer env ${name}=${raw}`);
  }
  return value;
}

const refillLock = parseIntEnv('REFILL_LOCK', 0);
if (refillLock !== 0 && refillLock !== 1) {
  throw new Error(`REFILL_LOCK must be 0 or 1, got ${refillLock}`);
}

export const config = {
  instance: process.env.INSTANCE_NAME || 'app',
  port: parseIntEnv('PORT', 3000),
  refillLock,
  l1TtlMs: parseIntEnv('L1_TTL_MS', 60000),
  l2TtlMs: parseIntEnv('L2_TTL_MS', 60000),
  lockTtlMs: parseIntEnv('LOCK_TTL_MS', 2000),
  pollMs: parseIntEnv('POLL_MS', 10),
  waitMaxMs: parseIntEnv('WAIT_MAX_MS', 2000),
  queryCostMs: parseIntEnv('QUERY_COST_MS', 50),
  pgPoolSize: parseIntEnv('PG_POOL_SIZE', 10),
  pg: {
    host: process.env.PGHOST || 'localhost',
    port: parseIntEnv('PGPORT', 5432),
    user: process.env.PGUSER || 'stampede',
    password: process.env.PGPASSWORD || 'stampede',
    database: process.env.PGDATABASE || 'stampede',
  },
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
};

export function toPublicConfig() {
  return {
    instance: config.instance,
    refillLock: config.refillLock,
    l1TtlMs: config.l1TtlMs,
    l2TtlMs: config.l2TtlMs,
    lockTtlMs: config.lockTtlMs,
    pollMs: config.pollMs,
    waitMaxMs: config.waitMaxMs,
    queryCostMs: config.queryCostMs,
    pgPoolSize: config.pgPoolSize,
  };
}
