TODO: repository link (must stay on line 1)

# C5 — Redis lock on cache refill vs. cache stampede

> At most three pages. Every number below must appear in a log under `results/`.

## Question

In a two-tier cache (in-process L1 + Redis L2) shared by 4 Node instances, how many
PostgreSQL queries does a Redis lock on cache refill save when a hot key expires under
200 concurrent requests, and how many milliseconds does it add to the p95 latency of
those requests?

## Setup

TODO: versions (Node, Redis, Postgres, every npm package; cited under Sources),
machine (CPU, RAM, OS), dataset, load generator.

## Baseline and change

- **Baseline:** two-tier cache (L1 in-process + L2 Redis), no lock on refill.
- **Change:** the same, with a Redis lock on refill. This is the only difference.

### Held fixed

- 4 Node instances sharing one Redis and one Postgres.
- The hot key is missing from both L1 (every instance) and L2 at the start of each burst.
- The p95 window is exactly the 200 concurrent requests of the expiry burst.
- Same machine, dataset, hot key, TTLs, concurrency (200), bursts per run,
  Redis/Postgres config, container resource limits, simulated query cost.
- TODO: actual values (TTLs, bursts per run, resource limits, warm-up procedure).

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

## Sources

TODO: each fact as "claim: official URL (read YYYY-MM-DD)".
