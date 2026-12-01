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
