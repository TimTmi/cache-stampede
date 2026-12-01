// Harness constants (contract §6, owner B). The defaults are the reported values.
// Only RUNS and BURSTS may be overridden from the env, for quick checks.

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive integer, got "${raw}"`);
  return n;
}

export const HOT_ID = 42;
export const APP_HOST = '127.0.0.1';
export const APP_PORTS = [3001, 3002, 3003, 3004];
export const CONCURRENCY = 200; // 50 per instance, round-robin

export const WARMUP_BURSTS = 2; // TBD in pilot, then frozen
export const BURSTS = envInt('BURSTS', 10); // TBD in pilot, then frozen
export const RUNS = envInt('RUNS', 10); // per mode, order ABAB…
export const PAUSE_MS = 500; // TBD in pilot, then frozen
export const COLD_RETRIES = 3; // a burst whose cold check fails this many times aborts the run

// Must match docker-compose.yml (A).
export const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
export const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
