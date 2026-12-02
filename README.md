# C5 — Multi-layer caching and cache stampede

Seminar study for CSC13114 (class 23KTPM1).
Team: 23127228 — Phạm Văn Minh · 23127395 — Trần Anh Khoa

## Question

In a two-tier cache (in-process L1 + Redis L2) shared by 4 Node instances, how many
PostgreSQL queries does a Redis lock on cache refill save when a hot key expires under
200 concurrent requests, and how many milliseconds does it add to the p95 latency of
those requests?

- **Baseline (`REFILL_LOCK=0`):** two-tier cache (L1 + L2), no lock on refill.
- **Change (`REFILL_LOCK=1`):** the same two-tier cache with a Redis lock (`SET NX PX` + compare-and-delete Lua release + L2 polling) on refill.

The findings are in [`REPORT.md`](REPORT.md).

## Prerequisites

- **Docker Engine / Docker Desktop** with **Docker Compose v2+** (tested on Docker `29.2.1`, Compose `v5.0.2`).
- **Node.js `>= 22.0.0`** (tested on `v22.20.0` LTS) and `npm`.
- **Free host ports** before starting the stack:
  - `3001`–`3004`: `app1`–`app4` (4 Node.js instances built from one image)
  - `5432`: PostgreSQL (`postgres:17.12-alpine`, with `pg_stat_statements` enabled and 10,000 deterministic rows seeded on first boot)
  - `6379`: Redis (`redis:7.4.12-alpine`, persistence disabled)

> **Port conflict note (PostgreSQL `5432` / Redis `6379`):** If a local PostgreSQL or Redis service is already listening on your host, either stop it before running the study, or override the published host ports with `PG_HOST_PORT` and/or `REDIS_HOST_PORT`. Both `docker-compose.yml` and the measurement harness read the same environment variables (`PG_HOST_PORT`, `REDIS_HOST_PORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`), e.g.:
>
> - PowerShell: `$env:PG_HOST_PORT="5433"; docker compose up -d --build --wait`
> - Bash/zsh: `PG_HOST_PORT=5433 docker compose up -d --build --wait`

## Quick start (from a fresh clone)

1. Clone this repository, enter the directory and check out the frozen measurement code:
   ```bash
   git clone https://github.com/TimTmi/cache-stampede.git
   cd cache-stampede
   git checkout measure-v2
   ```
   Every reported number comes from the `measure-v2` tag. Commits after it only add results and docs. Git warns about a "detached HEAD"; that is expected. `meta.json` records the tag only when you run from it.
2. Install pinned Node.js dependencies (`pg`, `redis`):
   ```bash
   npm ci
   ```
3. Run the unit tests (no Docker required):
   ```bash
   node --test
   ```
4. Build and start the 6-container stack (`postgres`, `redis`, `app1`–`app4`) and wait until all healthchecks pass:
   ```bash
   docker compose up -d --build --wait
   ```
   *(To start directly in lock mode, pass `REFILL_LOCK=1` in the environment.)*
5. Run the full measurement (10 runs per mode, about 5 minutes):
   ```bash
   npm run measure
   ```
6. Recompute the summary tables from saved logs without Docker:
   ```bash
   npm run summarize -- results/<run-dir>
   ```
   The reported run, `results/20261202-100146`, was committed after the tag, so it is on `main`:
   ```bash
   git checkout main
   npm run summarize -- results/20261202-100146
   ```

`npm run measure` prints the summary table and writes the raw output of every run under `results/`.
