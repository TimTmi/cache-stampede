https://github.com/TimTmi/cache-stampede

# C5 — Redis lock on cache refill vs. cache stampede

## Question

In a two-tier cache (in-process L1 + Redis L2) shared by 4 Node instances, how many
PostgreSQL queries does a Redis lock on cache refill save when a hot key expires under
200 concurrent requests, and how many milliseconds does it add to the p95 latency of
those requests?

## Setup

- **Stack** (`docker-compose.yml`): PostgreSQL 17.12 (`postgres:17.12-alpine`, with `pg_stat_statements`),
  Redis 7.4.12 (`redis:7.4.12-alpine`, persistence off), 4 app instances on Node.js 22.20.0
  (`node:22.20.0-alpine`). Only npm packages: `pg` 8.23.1 and `redis` (node-redis) 6.4.0, pinned exactly.
- **Data:** `items`, 10,000 deterministic ~1 KB rows (`db/init.sql`). The query is `SELECT id, payload, pg_sleep(0.05) FROM items WHERE id = $1`: a fixed 50 ms cost.
- **Load:** `npm run measure` (`scripts/measure.js`) on the host. One burst = 200 concurrent `GET /item/42`
  behind a promise barrier, round-robin over the 4 instances (50 each), via a keep-alive `http.Agent`
  with `maxSockets` 200.
  Queries per expiry: `pg_stat_statements`, cross-checked against the app's counters.
- **Runs:** 10 runs per mode in ABAB order, each with 2 warm-up and 10 measured bursts.
  Code at tag `measure-v2` (`285c371`).
- **Machines** (from each run's `meta.json`):

| | Reported run `results/20261202-100146` | Second machine `results/20261202-111812` |
|---|---|---|
| CPU, RAM | Intel i5-12500H, 16 logical CPUs, 15.3 GiB | Intel i5-1035G1, 8 logical CPUs, 19.8 GiB |
| OS, Docker | Linux (CachyOS, kernel 7.3.4), Docker 29.9.3, Compose 5.7.1 | Windows 10 (19045), Docker Desktop: Docker 29.2.1, Compose 5.0.2 |
| Harness Node, code | v26.13.1, tag `measure-v2`, clean | v22.20.0, `main` at `aec80c1` (no tag, clean); code identical to `measure-v2` |

## Baseline and change

- **Baseline:** two-tier cache (L1 in-process + L2 Redis), no lock on refill.
- **Change:** the same, with a Redis lock on refill. This is the only difference.

### Held fixed

Only `REFILL_LOCK` (0 or 1) differs: before every run the harness reads `/admin/config` from all 4
instances and stops otherwise. Values (contract §6, in each `meta.json`):

- 4 app instances sharing one Redis and one Postgres. Container limits: Postgres 1.0 CPU / 512 MB,
  Redis 0.5 CPU / 256 MB, each app 0.5 CPU / 256 MB.
- Query cost 50 ms (`pg_sleep`); `pg` pool 10 per instance (40 in total), so baseline's 50 requests per
  instance queue in about 5 rounds. Varied only in a side experiment (`docs/side-pool-size.md`; see Limits).
- L1 and L2 TTL 60 s each; bursts expire the key by deleting it, not by waiting for the TTL.
- Lock: TTL 2000 ms; waiters poll L2 every 10 ms for at most 2000 ms, then query the DB themselves.
- Hot key id 42; 200 concurrent requests per burst; run and burst counts as in Setup; 500 ms pause between bursts.

**Cold state, before every burst:** the harness deletes key 42 from all 4 L1s and Redis (`item:42`, plus the lock
key), then checks that neither tier holds it. A failed check is logged (`coldCheck:false`) and retried;
after 3 failures the measurement stops, so no burst is measured warm. Counters are then reset and the
`pg_stat_statements` count read. App containers are recreated at the start of every run; on a fresh process the
first burst's connections are accepted slowly, which is why 2 warm-up bursts per run are left out of every summary.

## Results

Median of 10 runs per mode `[min, max]`, IQR `q1, q3` for the reported run; each run = median of 10 measured bursts (40,000 requests/machine).

| Metric (per expiry burst) | Reported baseline (`20261202-100146`) | Reported lock (`20261202-100146`) | Second machine (`20261202-111812`, base → lock) |
|---|---|---|---|
| Postgres queries (`pg_stat_statements`) | 200 [200, 200] (IQR 200, 200) | **1 [1, 1]** (IQR 1, 1) | 161.5 [146.5, 200] → **1 [1, 1]** |
| Burst p95 latency, ms | 274.3 [270.2, 275.3] (IQR 273.4, 275.0) | **75.2 [70.0, 83.5]** (IQR 73.7, 76.3) | 403.7 [371.5, 499.0] → **224.2 [151.2, 277.7]** |
| Failed requests · burst L1 / L2 / DB | 0 · 0.0% / 0.0% / 100.0% | 0 · 0.0% / **99.5%** / **0.5%** | 0 → 0 · 0.0% / 17.1% / 80.8% → 0.0% / **99.5%** / **0.5%** |
| `l2-wait` / `db-timeout` · `poolWaitPeak` | 0 / 0 · 40 [40, 40] | **199** / **0** · **0 [0, 0]** | 0 / 0 · 40 → **199 [187.5, 199]** / **0** · **0 [0, 0]** |
| `lockAcquired` / `lockWaits` / `lockTimeouts` | 0 / 0 / 0 | 1 / 199 / 0 | 0 / 0 / 0 → 1 [1, 1.5] / 199 / 0 |

Paired ABAB deltas (10 pairs), `results/20261202-100146/summary.md`: the lock saved **199 [199, 199]** queries (−99.5%) and changed burst p95 by **−198.5 [−205.2, −186.7] ms** (IQR −201.3, −197.9). On the second machine (`results/20261202-111812/summary.md`), it saved **160.5 [145.5, 199]** queries and changed p95 by **−179.3 [−323.5, −142.9] ms** (IQR −228.1, −153.2). Both passed every check: `0` cold-check failures, `0/200` `pg_stat_statements` ≠ app mismatches, lowest peak in-flight `200`, configs differ only in `REFILL_LOCK`.

- **Why L1 = 0.0%:** all L1s start empty and all 200 requests check L1 before the first 50 ms refill ends (contract §8). On the second machine, 15/200 bursts had late L1 hits hidden by the 0.0% median.
- **Why p95 dropped (`docs/side-pool-size.md`):** baseline queued for the pool (~5 rounds of 50 ms, `poolWaitPeak = 40`). Raising the pool (`10 → 13 → 17 → 50`; `results/20261206-064110`, `-063652`, `-063209`) cut baseline p95 (`274.3 → 224.1 → 181.5 → 91.0 ms`, `poolWaitPeak` `40 → 37 → 33 → 0`) while lock p95 stayed `75.2–79.4 ms` and queries saved stayed `199`. Even with no queueing (`pool = 50`), the lock still lowered p95 by **15.8 [2.5, 30.5] ms** (likely container CPU contention; unmeasured).

## Recommendation

**Use a Redis refill lock** when several instances share a hot key behind a slow or pool-limited query: here it cut DB queries 99.5% (`200 → 1`) and burst p95 by nearly 200 ms, by removing pool queueing.

- **Costs & failure modes:** extra Redis traffic per miss (`SET NX PX`, a post-lock L2 `GET`, Lua `DEL`, `10 ms` polling `GET`s from 199 waiters); ~75 lines of lock code plus a Lua script (`app/src/redis.js`, `app/src/service.js`) with three knobs (`LOCK_TTL_MS`, `POLL_MS`, `WAIT_MAX_MS`); a winner stalled past `WAIT_MAX_MS` (2000 ms) makes waiters block 2 s, then hit Postgres together (a delayed stampede); a single Redis is unsafe under failover (`docs/sources.md` B3).
- **When NOT to use it:** cheap queries; low per-key concurrency or mostly unique keys (extra round-trips, nothing to coalesce); a **single app instance** (in-process singleflight needs no Redis); latency-sensitive paths on an uncontested DB that cannot afford a 2 s crash-wait. **Not measured:** per-instance singleflight (caps 4 instances at 4 queries without Redis), probabilistic early expiration, stale-while-revalidate.

## Limits of the measurement

- **Simulated expiry, burst-only hit rate:** a synchronous delete of every copy differs from real staggered TTL expiry; steady-state hit rate (mixed keys, real TTLs) was not measured.
- **Synthetic query cost, pool dependence:** `pg_sleep(0.05)` sleeps the session; we assume negligible CPU, so the pool (`PG_POOL_SIZE = 10`/instance) is the bottleneck. Pool size (`docs/side-pool-size.md`; `pool = 50` also raised `max_connections` to 300 via a Compose override not in `meta.json`) and `POLL_MS`/`WAIT_MAX_MS` strongly shape p95: a cheaper query or slower polling could make the lock add latency.
- **Single host, machine sensitivity:** all 6 containers share one host. Absolute p95 ranges did not overlap across machines (`274.3 / 75.2 ms` Linux vs `403.7 / 224.2 ms` Win10 Docker Desktop), and the second machine saw a partial baseline stampede (`17.1%` L2 hits); both still agreed on `lock = 1` query and a ~180–200 ms p95 reduction.

## Sources

All read 2026-12-01; full list with quotes in `docs/sources.md`.

- Node.js 22.20.0 released 2025-09-24 as LTS: https://nodejs.org/en/blog/release/v22.20.0
- Node.js 22 Maintenance LTS since 2025-10-21, EOL 2027-04-30; Node.js 26 Active LTS since 2026-10-28:
  https://github.com/nodejs/Release (`schedule.json`), https://nodejs.org/en/about/previous-releases
- PostgreSQL 17.12 released 2026-11-12, version 17 supported until 2029-11-08:
  https://www.postgresql.org/docs/release/17.12/, https://www.postgresql.org/support/versioning/
- Redis 7.4.12 released 2026-10-26 (security release): https://github.com/redis/redis/releases/tag/7.4.12
- Official Docker Hub images; our pinned `node:22.20.0-alpine` (an older 22.x patch) is no longer a supported tag
  (newest 22.x: `22.23.5-alpine`), so it still pulls but gets no updates; postgres runs init scripts only on an
  empty data directory: https://hub.docker.com/_/postgres, https://hub.docker.com/_/redis, https://hub.docker.com/_/node
- npm `pg` 8.23.1 (2026-09-30) and `redis` 6.4.0 (2026-11-23) are the `latest` dist-tags:
  https://registry.npmjs.org/pg, https://registry.npmjs.org/redis
- `SET … NX PX` sets the key only if absent, with an expiry in ms; lock release is a compare-and-delete Lua script;
  a single Redis is not a safe lock under failover: https://redis.io/docs/latest/commands/set/,
  https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/
- `--save ""` turns RDB off, AOF is off unless `appendonly yes`:

  https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/
- node-redis 6.4.0 `SET` takes `{ condition: 'NX', expiration }`; `quit()` is deprecated: `@redis/client` types (`SET.d.ts`), https://github.com/redis/node-redis/blob/master/docs/v4-to-v5.md
- `pg_stat_statements` needs `shared_preload_libraries`, counts `calls` per statement and tracks all databases
  (we filter on `dbid`): https://www.postgresql.org/docs/17/pgstatstatements.html
- `pg_sleep` makes the session's process sleep; `max_connections` defaults to about 100:
  https://www.postgresql.org/docs/17/functions-datetime.html#FUNCTIONS-DATETIME-DELAY,
  https://www.postgresql.org/docs/17/runtime-config-connection.html
- node-postgres `Pool`: requests wait in a FIFO queue when all `max` clients are busy: https://node-postgres.com/apis/pool
- Compose `cpus` / `mem_limit` limit a container (checked with `docker inspect`); `up --wait` waits until services
  are running or healthy: https://docs.docker.com/reference/compose-file/services/,
  https://docs.docker.com/reference/cli/docker/compose/up/
- Node `http.Agent` `maxSockets` is per host, default `Infinity`:
  https://nodejs.org/docs/latest-v22.x/api/http.html#new-agentoptions
