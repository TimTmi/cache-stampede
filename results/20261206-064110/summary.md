# Summary — results/20261206-064110

Commit `285c371` (tag `measure-v2`) · status: complete
Machine: 12th Gen Intel(R) Core(TM) i5-12500H, 16 CPUs, 15.3 GiB · Linux 7.3.6-3-cachyos (linux/x64) · Docker 29.10.1, Compose 5.8.1
Load: 10 baseline + 10 lock runs (ABAB), 10 measured + 2 warm-up bursts per run, 200 concurrent requests per burst.

Each cell: median across runs [min, max] (IQR q1, q3). A run's value is the median over its measured bursts; warm-up bursts are left out.

## Headline

| | baseline (`REFILL_LOCK=0`) | lock (`REFILL_LOCK=1`) |
|---|---|---|
| Postgres queries per expiry (`pg_stat_statements`) | 200 [200, 200] (IQR 200, 200) | 1 [1, 1] (IQR 1, 1) |
| p95 latency of the burst, ms | 224.1 [219.8, 231.0] (IQR 223.2, 228.0) | 76.2 [73.5, 82.7] (IQR 73.6, 77.9) |
| Failed requests, total over all measured bursts | 0 | 0 |

Paired by ABAB neighbours (lock run − the baseline run just before it), 10 pairs:

- Queries saved per expiry: **199 [199, 199] (IQR 199, 199)**
- p95 added by the lock: **-149.0 [-157.3, -140.2] (IQR -151.3, -143.3) ms**

## Hit rate per tier (burst window, share of the 200 requests)

Every L1 is empty when a measured burst starts (contract §8), so L1 is expected to be 0 in both modes.

| | baseline | lock |
|---|---|---|
| L1 | 0.0% [0.0%, 0.0%] (IQR 0.0%, 0.0%) | 0.0% [0.0%, 0.0%] (IQR 0.0%, 0.0%) |
| L2 (`l2` + `l2-wait`) | 0.0% [0.0%, 0.0%] (IQR 0.0%, 0.0%) | 99.5% [99.5%, 99.5%] (IQR 99.5%, 99.5%) |
| DB (`db` + `db-timeout`) | 100.0% [100.0%, 100.0%] (IQR 100.0%, 100.0%) | 0.5% [0.5%, 0.5%] (IQR 0.5%, 0.5%) |
| … of which `l2-wait` (requests) | 0 [0, 0] (IQR 0, 0) | 199 [199, 199] (IQR 199, 199) |
| … of which `db-timeout` (requests) | 0 [0, 0] (IQR 0, 0) | 0 [0, 0] (IQR 0, 0) |

## Lock and pool counters (per burst, summed over the 4 instances)

| | baseline | lock |
|---|---|---|
| `lockAcquired` | 0 [0, 0] (IQR 0, 0) | 1 [1, 1] (IQR 1, 1) |
| `lockWaits` | 0 [0, 0] (IQR 0, 0) | 199 [199, 199] (IQR 199, 199) |
| `lockTimeouts` | 0 [0, 0] (IQR 0, 0) | 0 [0, 0] (IQR 0, 0) |
| `poolWaitPeak` (busiest instance) | 37 [37, 37] (IQR 37, 37) | 0 [0, 0] (IQR 0, 0) |

## Checks

- Cold-check failures (bursts retried): 0
- Bursts where `pg_stat_statements` ≠ app counter: 0 of 200
- Lowest peak in-flight requests: 200 (target 200)
- All instances in all runs differ only in `REFILL_LOCK`: yes
- Unfinished runs left out: none

## Per run

| run | mode | bursts | queries | p95 ms | L2 | DB | failed |
|---|---|---|---|---|---|---|---|
| 1 | baseline | 10 | 200 | 228.2 | 0.0% | 100.0% | 0 |
| 2 | lock | 10 | 1 | 76.9 | 99.5% | 0.5% | 0 |
| 3 | baseline | 10 | 200 | 225.3 | 0.0% | 100.0% | 0 |
| 4 | lock | 10 | 1 | 82.7 | 99.5% | 0.5% | 0 |
| 5 | baseline | 10 | 200 | 228.0 | 0.0% | 100.0% | 0 |
| 6 | lock | 10 | 1 | 75.9 | 99.5% | 0.5% | 0 |
| 7 | baseline | 10 | 200 | 223.2 | 0.0% | 100.0% | 0 |
| 8 | lock | 10 | 1 | 73.5 | 99.5% | 0.5% | 0 |
| 9 | baseline | 10 | 200 | 223.3 | 0.0% | 100.0% | 0 |
| 10 | lock | 10 | 1 | 73.5 | 99.5% | 0.5% | 0 |
| 11 | baseline | 10 | 200 | 223.3 | 0.0% | 100.0% | 0 |
| 12 | lock | 10 | 1 | 75.0 | 99.5% | 0.5% | 0 |
| 13 | baseline | 10 | 200 | 222.4 | 0.0% | 100.0% | 0 |
| 14 | lock | 10 | 1 | 82.2 | 99.5% | 0.5% | 0 |
| 15 | baseline | 10 | 200 | 219.8 | 0.0% | 100.0% | 0 |
| 16 | lock | 10 | 1 | 76.5 | 99.5% | 0.5% | 0 |
| 17 | baseline | 10 | 200 | 231.0 | 0.0% | 100.0% | 0 |
| 18 | lock | 10 | 1 | 73.6 | 99.5% | 0.5% | 0 |
| 19 | baseline | 10 | 200 | 224.9 | 0.0% | 100.0% | 0 |
| 20 | lock | 10 | 1 | 77.9 | 99.5% | 0.5% | 0 |
