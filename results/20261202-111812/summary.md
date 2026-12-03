# Summary — results\20261202-111812

Commit `aec80c1` (no tag) · status: complete
Machine: Intel(R) Core(TM) i5-1035G1 CPU @ 1.00GHz, 8 CPUs, 19.8 GiB · Windows_NT 10.0.19045 (win32/x64) · Docker 29.2.1, Compose 5.0.2
Load: 10 baseline + 10 lock runs (ABAB), 10 measured + 2 warm-up bursts per run, 200 concurrent requests per burst.

Each cell: median across runs [min, max] (IQR q1, q3). A run's value is the median over its measured bursts; warm-up bursts are left out.

## Headline

| | baseline (`REFILL_LOCK=0`) | lock (`REFILL_LOCK=1`) |
|---|---|---|
| Postgres queries per expiry (`pg_stat_statements`) | 161.5 [146.5, 200] (IQR 153.5, 179) | 1 [1, 1] (IQR 1, 1) |
| p95 latency of the burst, ms | 403.7 [371.5, 499.0] (IQR 374.3, 474.6) | 224.2 [151.2, 277.7] (IQR 214.9, 234.0) |
| Failed requests, total over all measured bursts | 0 | 0 |

Paired by ABAB neighbours (lock run − the baseline run just before it), 10 pairs:

- Queries saved per expiry: **160.5 [145.5, 199] (IQR 152.5, 178)**
- p95 added by the lock: **-179.3 [-323.5, -142.9] (IQR -228.1, -153.2) ms**

## Hit rate per tier (burst window, share of the 200 requests)

Every L1 is empty when a measured burst starts (contract §8), so L1 is expected to be 0 in both modes.

| | baseline | lock |
|---|---|---|
| L1 | 0.0% [0.0%, 0.0%] (IQR 0.0%, 0.0%) | 0.0% [0.0%, 0.0%] (IQR 0.0%, 0.0%) |
| L2 (`l2` + `l2-wait`) | 17.1% [0.0%, 26.8%] (IQR 9.3%, 20.8%) | 99.5% [99.5%, 99.5%] (IQR 99.5%, 99.5%) |
| DB (`db` + `db-timeout`) | 80.8% [73.3%, 100.0%] (IQR 76.8%, 89.5%) | 0.5% [0.5%, 0.5%] (IQR 0.5%, 0.5%) |
| … of which `l2-wait` (requests) | 0 [0, 0] (IQR 0, 0) | 199 [187.5, 199] (IQR 198.5, 199) |
| … of which `db-timeout` (requests) | 0 [0, 0] (IQR 0, 0) | 0 [0, 0] (IQR 0, 0) |

## Lock and pool counters (per burst, summed over the 4 instances)

| | baseline | lock |
|---|---|---|
| `lockAcquired` | 0 [0, 0] (IQR 0, 0) | 1 [1, 1.5] (IQR 1, 1) |
| `lockWaits` | 0 [0, 0] (IQR 0, 0) | 199 [187.5, 199] (IQR 198.5, 199) |
| `lockTimeouts` | 0 [0, 0] (IQR 0, 0) | 0 [0, 0] (IQR 0, 0) |
| `poolWaitPeak` (busiest instance) | 40 [40, 40] (IQR 40, 40) | 0 [0, 0] (IQR 0, 0) |

## Checks

- Cold-check failures (bursts retried): 0
- Bursts where `pg_stat_statements` ≠ app counter: 0 of 200
- Lowest peak in-flight requests: 200 (target 200)
- All instances in all runs differ only in `REFILL_LOCK`: yes
- Unfinished runs left out: none

## Per run

| run | mode | bursts | queries | p95 ms | L2 | DB | failed |
|---|---|---|---|---|---|---|---|
| 1 | baseline | 10 | 153.5 | 474.6 | 23.3% | 76.8% | 0 |
| 2 | lock | 10 | 1 | 151.2 | 99.5% | 0.5% | 0 |
| 3 | baseline | 10 | 200 | 374.3 | 0.0% | 100.0% | 0 |
| 4 | lock | 10 | 1 | 215.6 | 99.5% | 0.5% | 0 |
| 5 | baseline | 10 | 167 | 399.2 | 16.5% | 83.5% | 0 |
| 6 | lock | 10 | 1 | 234.0 | 99.5% | 0.5% | 0 |
| 7 | baseline | 10 | 146.5 | 475.9 | 26.8% | 73.3% | 0 |
| 8 | lock | 10 | 1 | 277.7 | 99.5% | 0.5% | 0 |
| 9 | baseline | 10 | 164.5 | 374.2 | 17.8% | 82.3% | 0 |
| 10 | lock | 10 | 1 | 231.2 | 99.5% | 0.5% | 0 |
| 11 | baseline | 10 | 200 | 371.5 | 0.0% | 100.0% | 0 |
| 12 | lock | 10 | 1 | 218.4 | 99.5% | 0.5% | 0 |
| 13 | baseline | 10 | 153.5 | 408.2 | 12.8% | 76.8% | 0 |
| 14 | lock | 10 | 1 | 214.9 | 99.5% | 0.5% | 0 |
| 15 | baseline | 10 | 152 | 499.0 | 20.3% | 76.0% | 0 |
| 16 | lock | 10 | 1 | 234.0 | 99.5% | 0.5% | 0 |
| 17 | baseline | 10 | 158.5 | 441.1 | 20.8% | 79.3% | 0 |
| 18 | lock | 10 | 1 | 213.0 | 99.5% | 0.5% | 0 |
| 19 | baseline | 10 | 179 | 381.5 | 9.3% | 89.5% | 0 |
| 20 | lock | 10 | 1 | 230.1 | 99.5% | 0.5% | 0 |
