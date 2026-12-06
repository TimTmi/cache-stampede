https://github.com/TimTmi/cache-stampede

# C5 — Redis lock on cache refill vs. cache stampede

> At most three pages. Every number below must appear in a log under `results/`.

## Question

In a two-tier cache (in-process L1 + Redis L2) shared by 4 Node instances, how many
PostgreSQL queries does a Redis lock on cache refill save when a hot key expires under
200 concurrent requests, and how many milliseconds does it add to the p95 latency of
those requests?

## Setup

- **Stack** (`docker-compose.yml`): PostgreSQL 17.12 (`postgres:17.12-alpine`, with `pg_stat_statements`),
  Redis 7.4.12 (`redis:7.4.12-alpine`, persistence off), 4 app instances on Node.js 22.20.0
  (`node:22.20.0-alpine`). The app's only npm packages are `pg` 8.23.1 and `redis` (node-redis) 6.4.0, pinned exactly.
- **Data:** table `items`, 10,000 rows of about 1 KB, generated deterministically (`db/init.sql`).
  The item query is `SELECT id, payload, pg_sleep(0.05) FROM items WHERE id = $1`: a fixed 50 ms cost.
- **Load:** `npm run measure` (`scripts/measure.js`) on the host. One burst = 200 concurrent `GET /item/42`
  behind a promise barrier, round-robin over the 4 instances (50 each), from a Node `http.Agent`
  with `keepAlive` and `maxSockets` 200. Peak in-flight was logged as 200 in every burst.
  Queries per expiry come from `pg_stat_statements` and are cross-checked against the app's own counters.
- **Runs:** 10 runs per mode in ABAB order, each with 2 warm-up and 10 measured bursts.
  Code at tag `measure-v2` (`285c371`).
- **Machines** (from each run's `meta.json`):

| | Reported run `results/20261202-100146` | Second machine `results/20261202-111812` |
|---|---|---|
| CPU, RAM | Intel i5-12500H, 16 logical CPUs, 15.3 GiB | Intel i5-1035G1, 8 logical CPUs, 19.8 GiB |
| OS, Docker | Linux (CachyOS, kernel 7.3.4), Docker 29.9.3, Compose 5.7.1 | Windows 10 (19045), Docker Desktop: Docker 29.2.1, Compose 5.0.2 |
| Harness Node, code | v26.13.1, tag `measure-v2`, clean | v22.20.0, `main` at `aec80c1` (no tag, clean); same code as `measure-v2`, only `results/` and `.md` files differ |

The app image pins `node:22.20.0-alpine` on purpose, for reproducibility. It is an older 22.x patch:
Node 22 has been in Maintenance LTS since 2025-10-21 (EOL 2027-04-30), and Docker Hub no longer lists
the `22.20.0-alpine` tag (newest 22.x: `22.23.5-alpine`). The tag still pulls but gets no updates.

## Baseline and change

- **Baseline:** two-tier cache (L1 in-process + L2 Redis), no lock on refill.
- **Change:** the same, with a Redis lock on refill. This is the only difference.

### Held fixed

`REFILL_LOCK` (0 or 1) is the only setting that differs. Before every run the harness reads
`/admin/config` from all 4 instances and stops if anything other than `REFILL_LOCK` differs.
Values (contract §6, recorded in each `meta.json`):

- 4 app instances sharing one Redis and one Postgres. Container limits: Postgres 1.0 CPU / 512 MB,
  Redis 0.5 CPU / 256 MB, each app 0.5 CPU / 256 MB.
- Query cost 50 ms (`pg_sleep`). `pg` pool size 10 per instance (40 in total). With 50 requests per
  instance, baseline refills queue for the pool in about 5 rounds. This value shapes the p95 result strongly (see Limits). It was varied only in a side experiment, `docs/side-pool-size.md`.
- L1 and L2 TTL 60 s each. Bursts expire the key by deleting it, not by waiting for the TTL.
- Lock: TTL 2000 ms, waiters poll L2 every 10 ms for at most 2000 ms, then query the DB themselves.
- Hot key id 42; 200 concurrent requests per burst; 2 warm-up + 10 measured bursts per run;
  10 runs per mode, ABAB; 500 ms pause between bursts.

**Cold state, before every burst:** the harness deletes key 42 from the L1 of all 4 instances and deletes
`item:42` and the lock key from Redis. It then checks that no L1 holds the key and Redis does not either.
If the check fails, the burst is logged as `coldCheck:false`, skipped and retried; after 3 failures the
measurement stops. So no burst is measured warm. Counters are then reset and the `pg_stat_statements`
count is read. App containers are recreated at the start of every run, so each run starts from fresh
processes. The first burst on a fresh process is not a clean stampede: its connections are accepted
slowly, so some requests arrive after the first refill. That is why each run starts with 2 warm-up
bursts that are left out of every summary.

## Results

TODO: ≥5 runs, median and spread. Baseline vs change:
PostgreSQL queries per expiry, p95 latency (ms) over the burst, hit rate per tier (L1, L2, DB)
over the burst window. Say next to the table why L1 = 0 there: every L1 is empty when the burst
starts, and all 200 requests check L1 before the first refill can fill it (contract §8).

## Recommendation

TODO: what changed and by how much, what it costs, and when **not** to use it.

## Limits of the measurement

TODO: what would change the result. Include: hit rate is measured over the expiry burst only;
steady-state hit rate (mixed keys, real TTLs) was not measured.
Assumption: `pg_sleep` uses negligible CPU while it waits (the PostgreSQL docs only say the
process sleeps), so the bottleneck is the app's `pg` pool, not Postgres CPU.

## Sources

Full list with quotes: `docs/sources.md`. All read 2026-12-01.

- Node.js 22.20.0 released 2025-09-24 as LTS: https://nodejs.org/en/blog/release/v22.20.0 (read 2026-12-01)
- Node.js 22 in Maintenance LTS since 2025-10-21, EOL 2027-04-30; Node.js 26 Active LTS since 2026-10-28:
  https://github.com/nodejs/Release (`schedule.json`), https://nodejs.org/en/about/previous-releases (read 2026-12-01)
- PostgreSQL 17.12 released 2026-11-12, version 17 supported until 2029-11-08:
  https://www.postgresql.org/docs/release/17.12/, https://www.postgresql.org/support/versioning/ (read 2026-12-01)
- Redis 7.4.12 released 2026-10-26 (security release): https://github.com/redis/redis/releases/tag/7.4.12 (read 2026-12-01)
- Image tags are official Docker Hub images; `node:22.20.0-alpine` is no longer in the supported-tag list:
  https://hub.docker.com/_/postgres, https://hub.docker.com/_/redis, https://hub.docker.com/_/node (read 2026-12-01)
- npm `pg` 8.23.1 (2026-09-30) and `redis` 6.4.0 (2026-11-23) are the `latest` dist-tags:
  https://registry.npmjs.org/pg, https://registry.npmjs.org/redis (read 2026-12-01)
- `SET … NX PX` sets the key only if absent, with an expiry in ms: https://redis.io/docs/latest/commands/set/ (read 2026-12-01)
- Lock pattern `SET NX PX` + compare-and-delete Lua release; a single Redis is not a safe lock under failover:
  https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/ (read 2026-12-01)
- `--save ""` turns RDB off, AOF is off unless `appendonly yes`:
  https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ (read 2026-12-01)
- node-redis 6.4.0 `SET` options `{ condition: 'NX', expiration }`, the old shape and `quit()` deprecated: package
  types `@redis/client/dist/lib/commands/SET.d.ts`, https://github.com/redis/node-redis/blob/master/docs/v4-to-v5.md (read 2026-12-01)
- `pg_stat_statements` needs `shared_preload_libraries`, counts `calls` per statement and tracks all databases
  (we filter on `dbid`): https://www.postgresql.org/docs/17/pgstatstatements.html (read 2026-12-01)
- `pg_sleep` makes the session's process sleep:
  https://www.postgresql.org/docs/17/functions-datetime.html#FUNCTIONS-DATETIME-DELAY (read 2026-12-01)
- Postgres `max_connections` defaults to about 100: https://www.postgresql.org/docs/17/runtime-config-connection.html (read 2026-12-01)
- node-postgres `Pool`: requests wait in a FIFO queue when all `max` clients are busy:
  https://node-postgres.com/apis/pool (read 2026-12-01)
- Compose `cpus` / `mem_limit` limit a container (applied values checked with `docker inspect`):
  https://docs.docker.com/reference/compose-file/services/ (read 2026-12-01)
- `docker compose up --wait` waits until services are running or healthy:
  https://docs.docker.com/reference/cli/docker/compose/up/ (read 2026-12-01)
- The postgres image runs init scripts only on an empty data directory: https://hub.docker.com/_/postgres (read 2026-12-01)
- Node `http.Agent` `maxSockets` is per host, default `Infinity`:
  https://nodejs.org/docs/latest-v22.x/api/http.html#new-agentoptions (read 2026-12-01)
