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

export const WARMUP_BURSTS = 2; // frozen since measure-v1 (unchanged at measure-v2)
export const BURSTS = envInt('BURSTS', 10); // frozen since measure-v1 (unchanged at measure-v2)
export const RUNS = envInt('RUNS', 10); // per mode, order ABAB…
export const PAUSE_MS = 500; // frozen since measure-v1 (unchanged at measure-v2)
export const COLD_RETRIES = 3; // a burst whose cold check fails this many times aborts the run

// Same env vars and defaults as docker-compose.yml, so one override (e.g. PG_HOST_PORT when
// 5432 is taken) changes both. `||` matches Compose's `${VAR:-default}`: empty counts as unset.
// The database name matters: pg_stat_statements tracks every database, and backend.js filters on dbid = this one.
const env = (name, fallback) => process.env[name] || fallback;
const enc = encodeURIComponent;

export const REDIS_URL = `redis://127.0.0.1:${env('REDIS_HOST_PORT', '6379')}`;
export const DATABASE_URL = `postgres://${enc(env('PGUSER', 'stampede'))}:${enc(env('PGPASSWORD', 'stampede'))}`
  + `@127.0.0.1:${env('PG_HOST_PORT', '5432')}/${enc(env('PGDATABASE', 'stampede'))}`;
