# Side experiment: `pg` pool size (not the reported run)

**Question.** In the reported run the lock *lowers* p95 by about 200 ms. We explained this by pool
queueing: in baseline each instance sends 50 queries through `PG_POOL_SIZE` = 10, so about 5 rounds of
50 ms. With the lock, 1 query runs. If that is right, a larger pool should cut baseline p95 by about
50 ms per round removed while lock p95 stays the same. We expected that with no queueing at all,
the lock would *add* a few ms (its 10 ms polling).

**This relaxes the overload on purpose.** The pool of 10 in the reported run is deliberate: pool
queueing *is* the overload the study simulates (contract §3), and contract §3's rule keeps
`4 × PG_POOL_SIZE` well below `CONCURRENCY` and `max_connections`. Pools of 13 and 17 still follow that
rule but queue less. Pool 50 breaks it (4 × 50 = `CONCURRENCY`), so it removes the simulated overload
completely. These runs measure how much of the reported p95 result depends on that overload. They do not
replace the reported run.

**What changed.** Only `PG_POOL_SIZE` (per instance), set from the environment, which the app already
reads (`docker-compose.yml`). No code, harness or tracked Compose change. Code: tag `measure-v2`
(`285c371`), clean worktree. Machine A (same as the reported run), 2026-12-06. Same load as the reported
run: 10 runs per mode, ABAB, 2 warm-up + 10 measured bursts, 200 concurrent requests.
Every `meta.json` records the pool size in each instance's config (`runs[].configs`).

Pool 50 needs 4 × 50 = 200 Postgres connections, above the default `max_connections` of 100
(`docs/sources.md` B8). For that run only, Postgres got `max_connections=300` from an extra Compose
file outside the repo, passed with `COMPOSE_FILE`. `meta.json` does not record this setting. The file was:

```yaml
services:
  postgres:
    command: ["postgres", "-c", "shared_preload_libraries=pg_stat_statements", "-c", "max_connections=300"]
```

Commands (from a clean checkout of `measure-v2`):

```sh
COMPOSE_FILE=docker-compose.yml:/path/to/pg-maxconn.override.yml PG_POOL_SIZE=50 npm run measure
PG_POOL_SIZE=17 npm run measure
PG_POOL_SIZE=13 npm run measure
```

## Results

Median across 10 runs [min, max]. Each folder's `summary.md` has the full table. We also recomputed the
p95 medians and ABAB deltas from the JSONL files without `summarize.js`, and they match.

| Pool per instance (rounds of 50 ms in baseline) | Folder | `poolWaitPeak` baseline | Baseline p95, ms | Lock p95, ms | p95 added by the lock, ms | Queries per expiry, baseline → lock |
|---|---|---|---|---|---|---|
| 10 (5), reported run | `results/20261202-100146` | 40 | 274.3 [270.2, 275.3] | 75.2 [70.0, 83.5] | −198.5 [−205.2, −186.7] | 200 → 1 |
| 13 (4) | `results/20261206-064110` | 37 | 224.1 [219.8, 231.0] | 76.2 [73.5, 82.7] | −149.0 [−157.3, −140.2] | 200 → 1 |
| 17 (3) | `results/20261206-063652` | 33 | 181.5 [176.1, 187.4] | 79.4 [74.3, 89.5] | −101.0 [−111.4, −89.8] | 200 → 1 |
| 50 (1, no queue) | `results/20261206-063209` | 0 | 91.0 [85.4, 106.5] | 79.4 [71.8, 86.8] | −15.8 [−30.5, −2.5] | 200 → 1 |

All four runs: 0 cold-check failures, 0 failed requests, `pg_stat_statements` = app counter in 200 of
200 bursts, 200 requests in flight, instances differ only in `REFILL_LOCK`. Median baseline L2 share
0% in all four, but a few baseline bursts had L2 hits, which the medians hide: 3 of 100 bursts
(pool 10, at most 16 hits in one burst), 5 (pool 13, up to 50), 0 (pool 17), 6 (pool 50, up to 50). No L1 hits.

## What it shows

- **The queueing explanation holds.** Each round removed takes 43–50 ms off baseline p95
  (274.3 → 224.1 → 181.5, then −90.5 ms for the 2 rounds to 91.0). Lock p95 stays at 75–80 ms whatever
  the pool size. `poolWaitPeak` = 50 − pool size in every baseline burst.
- **Queries saved does not depend on the pool:** 199 per expiry at every pool size.
- **Our "few ms added" expectation was wrong.** With no pool queue (`poolWaitPeak` 0), the lock still
  *lowers* p95, by 15.8 [2.5, 30.5] ms. Baseline latencies spread from about 60 to 93 ms (median
  fastest 59.7, median p95 90.9), while lock latencies stay between about 63 and 81 ms. So 200 queries at
  once cost more than one query plus 10 ms polling. We think the cause is CPU contention in the
  containers (Postgres 1 CPU, each app 0.5 CPU, Redis 0.5 CPU, 200 queries and 200 `SET`s), but we did
  not measure CPU, so that is a hypothesis.

## Limits of this side experiment

- Machine A only, one day. Machine B was not re-run.
- The pool-50 run also changed `max_connections`, which `meta.json` does not record (see above).
- Lock p95 never got worse in these runs, but the lock still has costs the p95 doesn't show: 199 requests
  poll Redis every 10 ms, and if the lock holder dies, waiters wait up to `WAIT_MAX_MS` (2000 ms).
  A cheaper query or more CPU could still make the lock cost latency; not measured.
