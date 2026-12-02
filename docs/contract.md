# Interface contract — system under test ↔ measurement harness

Agreed 2026-12-01 by both members. A (23127228) owns the app and Compose; B (23127395) owns the harness, stats and `results/`.
Changing anything here takes a PR approved by both. Once `measure-v2` is tagged, the whole file is frozen.

## 1. The one difference

| | Baseline | Change |
|---|---|---|
| `REFILL_LOCK` | `0` | `1` |

Everything else is identical: same image, same code, same config values (§6). Every run starts by recreating the app containers with `REFILL_LOCK` set, so both modes start from fresh processes and get the same warm-up.

**Not in either mode:** in-process request coalescing ("singleflight"), stale-while-revalidate, early refresh. Each of them would be a second change.

## 2. Services (`docker-compose.yml`)

| Service | Image | Host port | Notes |
|---|---|---|---|
| `postgres` | `postgres:17.12-alpine` | 5432 | `shared_preload_libraries=pg_stat_statements`; an init script creates the extension, the table and the seed data |
| `redis` | `redis:7.4.12-alpine` | 6379 | no persistence (`--save "" --appendonly no`) |
| `app1`–`app4` | built from `./app` (`node:22.20.0-alpine`), one image | 3001–3004 | `REFILL_LOCK` comes from the env |

The harness runs on the host and connects through the published ports with the same env vars and defaults as `docker-compose.yml`: `PGUSER` / `PGPASSWORD` / `PGDATABASE` (default `stampede` each), `PG_HOST_PORT` (5432), `REDIS_HOST_PORT` (6379). It must use the app's database: `pg_stat_statements` tracks statements from every database on the server, so the harness filters on `dbid` = the app's database.

Every service has a healthcheck and fixed `cpus` / `mem_limit` (values in §6).

## 3. Data

- Table: `items(id int primary key, payload text not null)`.
- Seed: ids `1..N_ITEMS`, payload = a deterministic ~1 KB string built from the id (no randomness), so every clone gets the same data.
- Hot key: `HOT_ID` (one fixed id).
- **Item query, the only statement that counts as a DB load:**
  `SELECT id, payload, pg_sleep($2) FROM items WHERE id = $1`, with `$2 = QUERY_COST_MS / 1000`.
  It is the only statement in `pg_stat_statements` that contains `FROM items WHERE id`, which is how the harness finds it.
- **Where the overload comes from:** `pg_sleep` makes the backend process sleep for the given time (the docs say no more than that). Our assumption, listed under Limits, is that sleeping uses negligible CPU, so concurrent queries don't compete inside Postgres. What limits the DB is each instance's `pg` pool (`PG_POOL_SIZE`). Queries beyond it queue in the app. That queueing is the overload being simulated. Rule: `4 × PG_POOL_SIZE` stays well below `CONCURRENCY` and below Postgres `max_connections`. A CPU-bound query is deliberately not used, because its results depend too much on the machine. List it under Limits.

## 4. Cache keys and read path

- L2 key: `item:<id>`, value = JSON `{id, payload}`, `PX = L2_TTL_MS`.
- L1: a `Map` in each process, `id → {value, expiresAt}`, expiry `L1_TTL_MS`, checked on read. No extra package.
- Lock key: `lock:item:<id>`, value = a random token for each attempt.

Read path for `GET /item/:id`:

```
L1 hit (not expired)          → source "l1"
else L2 GET hit               → fill L1 → source "l2"
else refill:
  REFILL_LOCK=0: query DB → SET L2 → fill L1 → source "db"
  REFILL_LOCK=1:
    SET lock:item:<id> <token> NX PX LOCK_TTL_MS
    got it  → query DB → SET L2 → release (Lua: DEL only if value == token) → fill L1 → source "db"
    no lock → poll L2 GET every POLL_MS, until WAIT_MAX_MS
              filled    → fill L1 → source "l2-wait"
              timed out → query DB → SET L2 → fill L1 → source "db-timeout"
```

Release script (from the Redis docs' single-instance lock pattern):
`if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`

Missing id → 404, counts nothing. Redis or Postgres error → 500 with the message in the body. The harness counts any non-200, and any network error, as a failed request and logs it, and the burst is still kept. How a failed request enters p95: §8.

## 5. HTTP API (each instance)

| Method & path | Response |
|---|---|
| `GET /item/:id` | `200 {id, payload, source}`. Same `source` in header `x-cache-source`. |
| `GET /metrics` | `{l1Hits, l2Hits, l2WaitHits, dbQueries, dbTimeoutQueries, lockAcquired, lockWaits, lockTimeouts, poolWaitPeak}` counted since the last reset. `poolWaitPeak` = the most requests queued at once waiting for a pool connection (evidence that the pool limit was hit) |
| `POST /admin/reset-metrics` | `204`, zeroes every counter |
| `POST /admin/evict/:id` | `204`, removes the id from **this instance's L1** only |
| `GET /admin/state/:id` | `{inL1: boolean}` (true only if present and not expired) |
| `GET /admin/config` | effective config: `{instance, refillLock, l1TtlMs, l2TtlMs, lockTtlMs, pollMs, waitMaxMs, queryCostMs, pgPoolSize}` |
| `GET /health` | `200` once Redis `PING` and Postgres `SELECT 1` both succeed, otherwise `503` |

Counter meanings (one request moves exactly one of the first five):
`l1Hits` source l1 · `l2Hits` source l2 · `l2WaitHits` source l2-wait · `dbQueries` source db · `dbTimeoutQueries` source db-timeout.
`lockAcquired` / `lockWaits` / `lockTimeouts` stay 0 in baseline.
Every item query the app runs = `dbQueries + dbTimeoutQueries`. The harness checks this sum against `pg_stat_statements` (§7).

## 6. Fixed values (one config module in the app; harness constants in one module)

Frozen after the 2026-12-01 pilot (`3 runs/mode × 10 bursts` completed in 2m 07s → ~6.4 min projected for 10 runs/mode, 0 failures, 0 cold-check failures, 0 count mismatches). These values go into `REPORT.md` → Held fixed and into every `meta.json` at the `measure-v2` tag.

**Tags:** `measure-v1` (`c58fda6`) was set before the fact-check fixes M1–M3 (`docs/sources.md`) were in. No reported run uses it. `measure-v2` is the first `main` commit that has the fixes (PR #13), their AI-LOG entry (PR #14) and this note. None of the values in this table changed between the two. Reported runs must have `git.tag = "measure-v2"` and `git.dirty = false` in `meta.json`.

| Name | Owner | Value |
|---|---|---|
| `N_ITEMS` | A | `10000` |
| `HOT_ID` | A/B | `42` |
| `QUERY_COST_MS` | A | `50` |
| `L1_TTL_MS`, `L2_TTL_MS` | A | `60000`, `60000` (bursts expire the key by eviction, not by waiting) |
| `LOCK_TTL_MS` | A | `2000` (> worst-case refill) |
| `POLL_MS` | A | `10` |
| `WAIT_MAX_MS` | A | `2000` |
| `PG_POOL_SIZE` (per instance) | A | `10` (`40` total across 4 instances; 5 rounds per instance in baseline). Shapes the p95 result strongly: state it in Held fixed and Limits |
| container `cpus` / `mem_limit` | A | `postgres`: `1.0` / `512m`; `redis`: `0.5` / `256m`; `app1`–`app4`: `0.5` / `256m` each |
| `CONCURRENCY` | B | `200` (`50` per instance, round-robin) |
| `WARMUP_BURSTS` | B | `2` (the 1st burst on a fresh process is not a clean stampede, §8; the 2nd always was) |
| `BURSTS` (measured, per run) | B | `10` |
| `RUNS` (per mode) | B | `10`, order `ABAB…` |
| `PAUSE_MS` between bursts | B | `500` |

`RUNS` and `BURSTS` can be overridden from the env for quick checks. **The defaults are the reported values.**

## 7. One burst (harness)

1. `POST /admin/evict/HOT_ID` on all 4 instances, then Redis `DEL item:HOT_ID lock:item:HOT_ID`.
2. Cold check: `GET /admin/state/HOT_ID` is `inL1:false` on all 4, and `EXISTS item:HOT_ID` = 0. If it fails, log `coldCheck:false`, skip the burst and retry it. A burst is never measured warm.
3. `POST /admin/reset-metrics` on all 4. Snapshot `calls` of the item query from `pg_stat_statements`.
4. Fire 200 `GET /item/HOT_ID` behind a promise barrier, round-robin over ports 3001–3004. The client's connection limit must be ≥ 200 (set it explicitly). Time each request with `performance.now()`. Record peak in-flight.
5. When all have settled: read `/metrics` from all 4 and take the `pg_stat_statements` delta.

`dbQueries` reported = the `pg_stat_statements` delta. Cross-check = Σ(`dbQueries + dbTimeoutQueries`) across instances. Log both. If they disagree, flag the burst as `countMismatch:true`.

## 8. Results layout (B writes it; REPORT and slides only quote it)

```
results/<UTC yyyymmdd-hhmmss>/
  meta.json               git commit + tag, dirty flag, machine (CPU, RAM, OS, Docker, Node),
                          image tags, /admin/config of every instance per run, harness constants
  run-01-baseline.jsonl   one line per burst (warm-up included, flagged)
  run-02-lock.jsonl
  ...
  summary.json            every number REPORT/slides may quote
  summary.md              the same, as a table
```

One burst line:
`{run, mode, burst, warmup, coldCheck, peakInFlight, dbQueriesPg, dbQueriesApp, countMismatch, failed, latenciesMs:[200], sources:[200], metrics:{app1..app4}, errors?}`

- `sources[i]` is `null` for a failed request. `latenciesMs[i]` is its measured time, or `null` for a network error (no response).
- `errors: [{i, error}]` is present only when `failed > 0`: which request failed and why (`HTTP 500 …`, `ECONNRESET …`).

A failed cold check is its own line, and the burst is retried. After 3 failures of one burst the whole measurement stops, not just that run, because a missing run would unbalance the ABAB order. The lines written so far are kept, and `meta.json` records `status: "aborted: …"`:
`{run, mode, burst, warmup, attempt, coldCheck:false, inL1:[4 booleans, app1..app4], inL2}`. Summaries skip these lines.

Stats: p95 = nearest-rank over exactly the 200 latencies of one burst, **a failed request counting as infinitely slow** whatever its recorded time (decided 2026-12-01 by both members, before any real numbers). A failure can never make p95 look better; with more than 10 failed requests (5% of 200) the burst's p95 is ∞. The failed count per mode is reported next to p95. Per run = median over the measured bursts. Reported = median across runs, spread = min–max (plus IQR). **The lock's effect is computed per ABAB pair**: baseline run 2k−1 with lock run 2k, its neighbour in time, so machine drift cancels within a pair. Queries saved = baseline − lock, p95 added = lock − baseline, each reported as median [min–max] over the pairs (decided 2026-12-01, before any lock numbers existed). If a run's p95 is ∞, the p95 delta is not computed. Failed requests in either mode are flagged next to the deltas, because a failed request makes no query and so inflates "queries saved". Per-tier hit rate = share of the 200 sources that are `l1`, `l2` + `l2-wait`, and `db` + `db-timeout` (the split is also listed).

**Hit rate is measured over the burst window only** (decided 2026-12-01 by both members). The L1 share in the **measured** bursts is 0 in both modes: every L1 is empty when the burst starts, and all 200 requests check L1 before the first refill (≥ `QUERY_COST_MS`) can fill it. So the burst-window split is L2 vs DB, which is the stampede itself. This does **not** hold for the first burst on a freshly started process. Its first wave of incoming connections is accepted slowly, so some requests arrive after a refill and are served from L1 or L2 (16–25 L1 hits out of 200, seen 2026-12-01; see AI-LOG). That is one reason the warm-up bursts exist and are left out of every summary: from the second burst on, all 200 went to the DB. REPORT states why L1 = 0 next to the numbers and lists steady-state hit rate under Limits. No steady-state phase is added (it would be a second experiment).

`npm run measure` runs everything and prints `summary.md`. `npm run summarize -- results/<dir>` rebuilds `summary.*` from the JSONL without Docker.
