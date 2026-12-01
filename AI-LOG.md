# AI-LOG

One entry per task where an assistant did part of the work.

## 2026-11-26 — repo setup
Tool: Claude Code.
Asked for: a repo name, a starter README.md and .gitignore, and stubs for the required files.
Kept: repo name, README.md, .gitignore, file stubs
Changed: nothing
Rejected: nothing
By hand: created the repo and ran `git init`.

## 2026-11-27 — two-person work plan
Tool: Claude Code.
Asked for: a plan for the whole seminar for two people, with dependencies and parallel work, written from the brief, the AI-LOG template and the self-assessment template.
Kept: the turn-in date (Sun Dec 6, with Dec 13 as the fallback), the A = system / B = measurement split along an interface contract, the burst procedure and the stats definitions (plan §0.1–0.3).
Changed: plan schedule to take up Dec 1 and Dec 2
Rejected: plan schedule
By hand: reviewed the plan

## 2026-12-01 — interface contract (`docs/contract.md`)
Tool: Claude Code.
Asked for: the contract between the app and the harness, from plan §0.2–0.3.
Kept: the whole contract
Changed: add connection pool size to simulate DB being overloaded
Rejected: nothing
By hand: reviewed contract, added connection pool size

## 2026-12-01 — root `package.json`, Docker Compose, Postgres seed, and baseline app (`REFILL_LOCK=0`)
Tool: Antigravity.
Asked for: an implementation plan for Tue Dec 1 (Minh's half), root `package.json` with `pg` and `redis`, `docker-compose.yml` with pinned image tags and resource limits, deterministic `db/init.sql` with `pg_stat_statements`, and the Node.js baseline app (`REFILL_LOCK=0`) matching `docs/contract.md`.
Kept: pinned root `package.json` (`pg@8.23.1`, `redis@6.4.0`), `docker-compose.yml` (6 services, healthchecks, CPU/memory limits), deterministic SQL seed (`db/init.sql`), and `node:http` baseline app modules under `app/src/`.
Changed: switched from a separate `app/package.json` to a single shared root `package.json` + `package-lock.json` after syncing with B (Khoa) so the harness and app share one exact dependency set; moved `build:` onto `app1` only (with `pull_policy: never` on `app2`–`app4`) after Docker Compose v5 / containerd hit a parallel export collision (`image already exists`) when all 4 services shared `build:` + the same `image:` tag.
Rejected: initial unverified Docker image patch-tag guesses (`postgres:17.7-alpine`, `redis:7.4.7-alpine`); queried the Docker Hub tags API directly to verify and pin `postgres:17.12-alpine`, `redis:7.4.12-alpine`, and `node:22.20.0-alpine`.
By hand: reviewed the plan, confirmed the shared `package.json` design with B, created branches (`a/package-json`, `a/compose-and-app-baseline`), merged the `package.json` PR, restarted Docker Desktop to clear stale VM DNS, and verified all 6 containers healthy, resource limits applied (`docker inspect`/`docker stats`), seed count, read path, `pg_stat_statements` parity, and `poolWaitPeak` under concurrency.

## 2026-12-01 — Redis refill lock (`REFILL_LOCK=1`), lock unit tests, and `README.md` prerequisites
Tool: Antigravity.
Asked for: an implementation plan and code for Wed Dec 2 (Minh's half): `SET NX PX` + compare-and-delete Lua release in `app/src/redis.js`, `REFILL_LOCK=1` refill/polling/timeout path in `app/src/service.js`, automated lock tests in `app/test/lock.test.js`, and prerequisites in `README.md`.
Kept: `acquireLock`/`releaseLock` (Lua compare-and-delete) in `app/src/redis.js`, `createItemService` with `REFILL_LOCK=1` polling (`l2-wait`) and timeout fallback (`db-timeout`), `node:test` suite in `app/test/lock.test.js`, and English prerequisites + port-conflict guidance in `README.md`.
Changed: added a post-lock L2 double-check in `app/src/service.js` to avoid a duplicate DB refill on lock handoff, and added `PG_HOST_PORT` / `REDIS_HOST_PORT` override instructions in `README.md` after catching a real Windows local `postgres.exe` conflict on port `5432`.
Rejected: nothing.
By hand: reviewed the plan, approved the L2 double-check design, switched to branch `a/refill-lock`, and verified unit tests plus live Docker `REFILL_LOCK=1` & `harness/burst.js` runs.

## 2026-12-01 — harness core (stats, burst runner, stub)
Tool: Claude Code.
Asked for: B's day-1 work from plan §2a: the stats module with tests, the burst runner per contract §7, and a stub of the app so the harness can run before A's app exists.
Kept: `harness/stats.js` (nearest-rank p95, median, quartiles, per-tier shares) and its 9 tests; the burst runner, HTTP client and Redis/Postgres backend; the stub, kept only until the Wed Dec 2 gate.
Changed: nothing yet; waiting for A's review.
Rejected: nothing yet.
By hand: chose the stats definitions at kickoff (plan §0.3) before any numbers existed; settled the package.json ownership with A. Ran the stub end to end (peak in-flight 200, pg count = app count, baseline 200 queries vs lock 1) and a forced cold-check failure (3 logged attempts, then the run aborts), checked its Redis calls against the installed client (`node_modules/@redis/client`, v6.4.0). Running against the stub showed the L1 share inside a burst is 0 in both modes by construction (all 200 requests arrive before any L1 fill). Decided with A to report per-tier hit rate over the burst window only, explain why L1 = 0 there, and list steady-state hit rate under Limits (contract §8).
