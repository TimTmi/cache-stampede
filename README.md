# C5 — Multi-layer caching and cache stampede

Seminar study for CSC13114 (class 23KTPM1).
Team: 23127228 — Phạm Văn Minh · 23127395 — Trần Anh Khoa

## Question

In a two-tier cache (in-process L1 + Redis L2) shared by 4 Node instances, how many
PostgreSQL queries does a Redis lock on cache refill save when a hot key expires under
200 concurrent requests, and how many milliseconds does it add to the p95 latency of
those requests?

- **Baseline:** two-tier cache, no lock on refill.
- **Change:** the same two-tier cache with a Redis lock on refill.

The findings are in [`REPORT.md`](REPORT.md).

## Running the measurement

> Work in progress. These steps will be filled in and tested from a fresh clone before
> turn-in.

1. Install Docker (with Docker Compose) and Node.js.
2. Clone this repository and `cd` into it.
3. `npm install`
4. `docker compose up -d`
5. `npm run measure`

`npm run measure` prints the results and writes the raw output of each run under `results/`.
