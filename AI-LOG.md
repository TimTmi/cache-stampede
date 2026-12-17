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

## 2026-12-01 — pilot run, `poolWaitPeak` bug fix, and freezing parameters (`docs/contract.md` §6)
Tool: Antigravity.
Asked for: a two-phase plan for pilot + parameter freeze + `measure-v1` + full runs, executing the pilot (`RUNS=3`, `BURSTS=10`), and freezing the `TBD` values in `docs/contract.md`.
Kept: all starting config defaults (pilot completed in 2m 07s → ~6.4 min projected for 10 runs/mode; 0 failed, 0 cold-check failures, 0 count mismatches; baseline 200 → lock 1 queries, p95 317.5 ms → 147.8 ms).
Changed: fixed `poolWaitPeak` in `app/src/db.js` after the pilot showed `poolWaitPeak = 1` in lock mode despite only 1 DB query running against `PG_POOL_SIZE = 10` (`pg-pool`'s `pool.waitingCount` briefly counts a single caller while checking out/opening a client). Replaced `Math.max(pool.waitingCount, activeRequests - pgPoolSize)` with `Math.max(0, activeRequests - config.pgPoolSize)`.
Rejected: keeping `pool.waitingCount` in `poolWaitPeak`, which would have misreported pool saturation in lock mode.
By hand: stopped local `postgresql-x64-15` service on port 5432, restarted Docker Desktop, reviewed pilot summary numbers, verified `poolWaitPeak = 0` in lock mode after the fix, and prepared the `a/pilot-freeze` PR.

## 2026-12-01 — harness core (stats, burst runner, stub)
Tool: Claude Code.
Asked for: B's day-1 work from plan §2a: the stats module with tests, the burst runner per contract §7, and a stub of the app so the harness can run before A's app exists.
Kept: `harness/stats.js` (nearest-rank p95, median, quartiles, per-tier shares) and its 9 tests; the burst runner, HTTP client and Redis/Postgres backend; the stub, kept only until the Wed Dec 2 gate.
Changed: the "L1 share is 0 by construction" claim in By hand below turned out wrong against the real app (see the `npm run measure` entry: late L1 hits on a fresh process, fixed with warm-up bursts and contract §8). The claim is left as written so the record shows it.
Rejected: nothing in the code; the stub was deleted at the integration gate, as planned (see that entry).
By hand: chose the stats definitions at kickoff (plan §0.3) before any numbers existed; settled the package.json ownership with A. Ran the stub end to end (peak in-flight 200, pg count = app count, baseline 200 queries vs lock 1) and a forced cold-check failure (3 logged attempts, then the run aborts), checked its Redis calls against the installed client (`node_modules/@redis/client`, v6.4.0). Running against the stub showed the L1 share inside a burst is 0 in both modes by construction (all 200 requests arrive before any L1 fill). Decided with A to report per-tier hit rate over the burst window only, explain why L1 = 0 there, and list steady-state hit rate under Limits (contract §8).

## 2026-12-01 — `npm run measure` orchestration (`scripts/measure.js`)
Tool: Claude Code.
Asked for: `scripts/measure.js` per plan §2a and contract §1, §7, §8: build the image, start Postgres + Redis, recreate `app1`–`app4` for each run with only `REFILL_LOCK` changed, ABAB order, warm-up + measured bursts, `results/<UTC stamp>/run-NN-<mode>.jsonl` + `meta.json`, then summarize.
Kept: the whole script, including a check before every run that all 4 instances' `/admin/config` report the run's mode and are otherwise identical (so "only `REFILL_LOCK` differs" is checked on every run, not just stated), and `meta.json` rewritten after every run so an aborted measurement still leaves a record.
Changed: the progress line now prints the L1 share too (the first version showed only L2 and DB, which hid the problem below); a 3rd failed cold check now stops the whole measurement, and contract §8 says so.
Rejected: our own claim from the harness-core entry above, written with the assistant, that the L1 share in a burst is 0 "by construction". The stub could not show otherwise: it is one process with no startup cost.
By hand: ran a smoke test (`RUNS=1 BURSTS=2`) against the real stack: baseline 200 queries per measured burst, app counter = `pg_stat_statements`, 200 in flight, p95 ≈ 272–279 ms; lock run all HTTP 501 as expected until A's lock path lands. Warm-up burst 1 showed 23 L1 hits, contradicting the claim. **How we caught it:** the per-tier split of burst 1 didn't add up to "all DB". To find the cause we ran a 2×2 (fresh/warm process × fresh/warm client sockets, 3 reps, baseline): L1 hits appeared only on a fresh process with fresh connections (25, 16, 23), never on a fresh process whose sockets were opened first by a no-I/O request, nor on a warm process with a new client (all 0). In every rep the fastest L1-served request was no faster than the fastest DB-served one (61–75 ms, query cost 50 ms), so those requests reached the app late. Conclusion: a new process's first wave of connections is accepted slowly. The burst after it was 200/200 DB every time, so measured bursts are unaffected and the warm-up bursts are needed. Contract §8 corrected.

## 2026-12-01 — `npm run summarize` (`scripts/summarize.js`, `harness/summary.js`)
Tool: Claude Code.
Asked for: `scripts/summarize.js` per contract §8: read a results folder, skip warm-up and failed cold-check lines, median per run, median [min–max] (IQR from 8 runs) per mode, write `summary.json` + `summary.md`, work without Docker.
Kept: the logic as a pure module (`harness/summary.js`) with 6 unit tests on synthetic folders whose answers are known; the thin CLI (`scripts/summarize.js`, newest folder if no argument); the checks section (cold-check failures, pg ≠ app counter, lowest peak in-flight, configs differ only in `REFILL_LOCK`, unfinished runs left out); `Infinity` written as the string `"Infinity"` in JSON instead of `null`.
Changed: the contract did not say how to compute "p95 added" and "queries saved" or their spread. We chose per-ABAB-pair differences (contract §8), before any lock numbers existed. After a real run in which every lock request failed (HTTP 501, lock path not written yet), the summary printed "queries saved: 200", because a failed request makes no query. Added a warning next to the deltas whenever either mode has failed requests, and a test for it.
Rejected: nothing.
By hand: ran `RUNS=2 BURSTS=3 npm run measure` against the real stack and re-ran `npm run summarize` on its folder without Docker. Read the result against the logs: baseline 200 queries, p95 273.5 [270.9–276.1] ms, 0 mismatches, peak in-flight 200, `poolWaitPeak` 40 (50 requests per instance − 10 pool connections). Lock runs all ∞ / 1200 failed, as expected until A's lock path lands. That run also showed a bug in `measure.js`: a failed image build (Docker Hub unreachable) left `meta.json` at `status: "running"`; fixed by moving the stack start-up inside the `try`.

## 2026-12-01 — integration gate; harness freeze prep
Tool: Claude Code.
Asked for: a review of A's lock PR against the contract, the gate run, and B's part of the freeze.
Kept: the gate run (`RUNS=2 BURSTS=3`, commit `6fabe2a`, folder `results/20261201-092216`, not a reported run): 0 cold-check failures, baseline 200 queries per expiry, lock 1 (199 `l2-wait`, 0 timeouts), 0 pg ≠ app mismatches in 12 bursts, 0 failed requests, 200 in flight. B's harness values set in contract §6 (`WARMUP_BURSTS` 2, `BURSTS` 10, `PAUSE_MS` 500). The stub (`harness/stub.js`, `harness/try-stub.js`) was deleted.
Changed: `summary.md` ranges are now `[min, max]`, because the gate's negative p95 delta printed as `-208.3–-192.9`. `npm test` now runs every test (`node --test`), so A's lock tests run too. The assistant also edited A's parts of the contract (§4, the A-owned §6 values) and the README; we reverted those so A makes them, and sent A the gate numbers and suggested values instead.
Rejected: tuning anything after seeing that the lock *lowers* p95 (271.7 → 71.1 ms in the gate run) instead of adding to it. Plan §0.3 says not to tune a result away. The cause is pool queueing (50 requests per instance through `PG_POOL_SIZE` = 10 → 5 rounds of 50 ms); it belongs in REPORT's Limits section.
By hand: read A's lock code against contract §4 (`SET NX PX`, token, Lua compare-and-delete, poll and timeout fallback, baseline path unchanged); found the L2 double-check missing from the contract and passed it to A.

## 2026-12-01 — fact-check list (plan §4)
Tool: Claude Code (web fetch of official pages, npm registry, GitHub API, the installed package's type definitions).
Asked for: every version, date and API fact we rely on, checked against an official source with the date read.
Kept: `docs/sources.md`, which has 8 version facts and 14 behaviour facts, each with its URL and a short quote. Where possible, facts were also checked on the running stack: `node -v`, `redis-server --version`, `postgres --version` in the containers, and `docker inspect` showing that the `cpus`/`mem_limit` values really are applied.
Changed: four statements the assistant had written earlier (contract, code, README) did not match the sources:
- M1: the contract said `pg_stat_statements` only sees the connected database. The PostgreSQL 17 docs say it "tracks statistics across all databases of the server". The number was still right, because the harness filters on `dbid`.
- M2: the contract said `pg_sleep` "uses no CPU". The docs only say the process sleeps, so this is now stated as our assumption.
- M3: the app's lock code uses `set(…, { NX: true, PX })` and `quit()`. Both are marked `@deprecated` in node-redis 6.4.0's own type definitions (`SET.d.ts`) and in its v4-to-v5 migration guide. An assistant in an earlier session pointed us to the installed package's types; Khoa remembered it at this step and checked `SET.d.ts`.
- M4: `node:22.20.0-alpine` is no longer in Docker Hub's supported-tag list, and Node 22 has been in Maintenance LTS since 2025-10-21.
Rejected: the fetch tool's own page summaries in two places where they contradicted the page text. It claimed there was "no 6.4.0 release" on the node-redis releases page, but the page text lists it as Latest. It claimed "no release date" on the PostgreSQL 17.12 page, but the page says 2026-11-12. We kept the verbatim text. The tool could not resolve redis.io, so those pages were read with curl instead.
By hand: the assistant did the web reading. Khoa ran the checks on the running stack (`node -v`, `redis-server --version`, `postgres --version`, `docker inspect`) and opened `SET.d.ts` for M3.

## 2026-12-02 — fact-check fixes M1–M3, Node pin note M4 (PR #13)
Tool: Claude Code.
Asked for: the fixes `docs/sources.md` lists for M1–M3 on a separate branch: switch `app/src/redis.js` to `{ condition: 'NX', expiration: { type: 'PX', value } }` and `close()`, reword contract §2 and §3, and leave the Node pin (M4) as it is but note it in REPORT → Setup.
Kept: the `acquireLock` and `closeRedis` changes; also `setL2Item`'s `{ PX }` switched to `expiration`, since bare `PX` is `@deprecated` in the same `SET.d.ts`. Contract §2 now says `pg_stat_statements` tracks every database and the harness filters on `dbid`. Contract §3 now says only that `pg_sleep` makes the process sleep, and calls "negligible CPU" our assumption. The same wrong M1 claim in a comment at `harness/config.js:25` was fixed too (comment only). REPORT → Setup has the M4 note, and REPORT → Limits has the `pg_sleep` CPU assumption, as M2's fix says.
Changed: nothing.
Rejected: nothing.
By hand: the assistant pointed out that `measure-v1` was already tagged (`c58fda6`), while `sources.md` wanted M3 fixed before the tag and the contract is frozen after it. We decided to merge the fixes anyway, add a v2 tag later and update the docs to match. Checks: `npm test` 21/21; the changed lock and L2 functions run against a live Redis (one lock holder, wrong token can't release, expiries 5000/3000 ms, `close()` disconnects). The `RUNS=2 BURSTS=3` check from M3's fix was not run before merging. Merged PR #13.

## 2026-12-02 — `measure-v2` tag and doc updates
Tool: Claude Code.
Asked for: what comes next after the fact-check list; then, once PR #13 was merged, the doc updates for the `measure-v2` tag we had already decided on (see the entry above).
Kept: a tag note in contract §6 (`measure-v1` = `c58fda6`, older than the fixes, used by no reported run; reported runs must show `git.tag = "measure-v2"` and `dirty: false` in `meta.json`), a Status column for M1–M4 in `docs/sources.md`, `measure-v2` in plan §1 and §7, and the comments on the harness constants.
Changed: nothing.
Rejected: the assistant's suggestion to force-move `measure-v1` (`git tag -f` + `git push -f`). That tag was already on origin, and we had already chosen a new tag.
By hand: Checked `git diff measure-v1 main`: only `app/src/redis.js` (M3) and comments changed. None of the contract §6 values changed. `npm test` 21/21. Ran the `RUNS=2 BURSTS=3` check that the PR #13 entry says was skipped (on commit `eeac494` plus these uncommitted doc edits, so `dirty: true`; a throwaway check, its results folder was deleted, not committed): 0 cold-check failures, 0 of 12 bursts with pg ≠ app counter, 200 in flight, 0 failed requests, baseline 200 → lock 1 queries, p95 276.1 → 76.2 ms.

## 2026-12-02 — check of the full run, README checks out `measure-v2`
Tool: Claude Code.
Asked for: a check of the full measurement (`results/20261202-100146`), whether to merge it before the other member reviewed it, and the README fix that followed.
Kept: the run as the reported one. `meta.json`: tag `measure-v2`, commit `285c371`, `dirty: false`, status complete, 4 min 27 s. Recomputed from the 20 JSONL files with our own script, without `summarize.js`: every per-run p95, every per-mode median and every ABAB delta match `summary.md` (baseline 274.3 ms, lock 75.2 ms, delta −198.5 [−205.2, −186.7] ms; 200 → 1 queries). All 200 measured bursts passed the cold check, had 200 latencies and 200 in flight, 0 failed requests and no L1 hits, and pg = app counter = the per-instance `/metrics` sum. README Quick start: `git checkout measure-v2` after the clone; the reported run is named and lives on `main`; an outdated "coming in the measurement harness PR" note was removed.
Changed: the assistant's first commit steps for the results folder did not mention the README. It found the gap only when we asked whether we could merge before the review, after the merge had already happened.
Rejected: nothing.
By hand: Khoa ran the full measurement, read the summary and merged PR #16 before Minh's review; Minh then reviewed it in person (no GitHub review). **Caught gap:** after the results merge, `main` is no longer at `measure-v2`, but the README went straight from `git clone` to `npm run measure`. Every fresh clone, including our second-machine run and the graders', would have recorded `tag: null` in `meta.json` even though the code is the same.

## 2026-12-03 — check of the second-machine run (`results/20261202-111812`, PR #18)
Tool: Claude Code.
Asked for: a comparison of Minh's second-machine run with the reported run, recomputed from the JSONL files: what in it differs from machine A.
Kept: the run as a second-machine row next to the reported run, not as a replacement. `meta.json`: commit `aec80c1`, `dirty: false`, status complete; Windows 10, Docker Desktop 29.2.1, i5-1035G1, 8 CPUs. Recomputed from the 20 JSONL files without `summarize.js`: the numbers match `summary.md` (baseline 161.5 [146.5, 200] queries per expiry, lock 1 [1, 1]; p95 403.7 → 224.2 ms; p95 added −179.3 [−323.5, −142.9] ms). All checks pass: 0 cold-check failures, 0 failed requests, pg = app counter in 200 of 200 bursts, 200 in flight. Three findings:
- **Partial stampede.** Baseline served a median 17.1% of requests from L2 (0–26.8% across runs), so it made 161.5 queries per expiry, not 200. Over the 66 baseline bursts that had L2 hits, the fastest L2-served request (median 110 ms) was slower than the fastest DB-served one (median 81 ms): the requests reached the containers spread out in time, and the late ones found L2 already filled. Docker Desktop's port forwarding as the cause is a hypothesis we did not test.
- **L1 hits that the median hides.** 15 of the 200 measured bursts (10 baseline, 5 lock) had L1 hits, up to 46 in one burst, while the per-mode median L1 share is 0.0%. Contract §8's statement that the L1 share in measured bursts is 0 holds on machine A only.
- **`tag: null`.** The run was made on `main` (`aec80c1`), not on `measure-v2`, although the README already said `git checkout measure-v2` at that commit (PR #17). The code is the same: `git diff measure-v2 aec80c1` touches only `results/` and `.md` files.
Changed: when we re-checked these numbers for this entry (2026-12-06), the assistant found that the first comparison took the fastest-DB median (75 ms) over all 100 baseline bursts but the fastest-L2 median (110 ms) over only the 66 with L2 hits. Over the same 66 bursts the DB figure is 81 ms, as above. The finding stands.
Rejected: nothing.
By hand: Khoa looked over Minh's results to see that they were sensible, then had the assistant compare the two runs. Minh merged PR #18 with only a Copilot review, as we had merged PR #16 before a review.

## 2026-12-06 — REPORT: repo link, Setup, Held fixed, Sources (B's half)
Tool: Claude Code.
Asked for: B's sections of `REPORT.md` (plan §5): the repo link on line 1, Setup (versions, both machines, dataset, load), Held fixed (contract §6 values and the cold-state procedure) and Sources (from `docs/sources.md`, as "claim: URL (read date)").
Kept: Setup, Held fixed, Sources.
Changed: nothing.
Rejected: nothing.
By hand: reviewed the written sections.

## 2026-12-06 — side experiment: `pg` pool size (`docs/side-pool-size.md`)
Tool: Claude Code.
Asked for: a way to test, without touching code, our explanation of why the lock lowers p95 (pool queueing), and our expectation that with no queueing it would add a few ms; then to run it and record it.
Kept: three side runs on machine A at tag `measure-v2` from a clean worktree, changing only `PG_POOL_SIZE` from the environment: 13, 17 and 50 (`results/20261206-064110`, `-063652`, `-063209`). For pool 50, Postgres's `max_connections` was raised to 300 with an extra Compose file passed through `COMPOSE_FILE`, outside the repo; `meta.json` doesn't record it, so `docs/side-pool-size.md` and each folder's `NOTE.md` do. Baseline p95 fell 274.3 → 224.1 → 181.5 → 91.0 ms as the pool grew, while lock p95 stayed at 75–80 ms and queries saved stayed 199. The p95 medians and ABAB deltas were recomputed from the JSONL files without `summarize.js` and match.
Changed: our own expectation. With no pool queue (`poolWaitPeak` 0) the lock still lowered p95, by 15.8 [2.5, 30.5] ms, instead of adding a few ms. CPU contention is our guess at the cause; CPU was not measured. The assistant's first draft of the side-experiment doc said baseline L2 share was 0% in all four runs; re-checking per burst showed a few baseline bursts with L2 hits (up to 50) that the medians hide, including 3 bursts in the reported run. Corrected before committing.
Rejected: nothing.
By hand: Khoa asked for the theory to be tested and chose to run it without code changes. The assistant suggested the free check from existing logs first (baseline's unqueued first round vs lock latencies, machine A: 64.9 vs 68.0 ms median). The Docker Desktop hypothesis for machine B was not tested (it needs Docker Engine inside WSL2 on Minh's machine). Khoa pointed out that the pool of 10 was chosen on purpose to simulate the overload, and asked whether these runs remove it. They do: pool 50 breaks contract §3's rule (`4 × PG_POOL_SIZE` well below `CONCURRENCY`). The assistant then added a paragraph at the top of `docs/side-pool-size.md` saying the runs relax the overload on purpose and do not replace the reported run. Khoa reviewed the results and the doc.

## 2026-12-06 — results index (`results/README.md`)
Tool: Claude Code.
Asked for: whether to rename the result folders now that there are side runs next to the reported run.
Kept: the folder names as the harness writes them, and a new `results/README.md` that says which folder is the reported run, which is the second machine and which are side runs.
Changed: nothing.
Rejected: renaming, on the assistant's advice. The names match `startedAt` in each `meta.json` and appear in each `summary.md` header and in README, AI-LOG and `docs/side-pool-size.md`. A renamed folder would still sort after the dated ones for `npm run summarize` with no argument. A subfolder would make that command fail.
By hand: Khoa asked the question and reviewed the index. The assistant re-ran `npm run summarize -- results/20261202-100146` with the index in place; its output didn't change.

## 2026-12-07 — REPORT (Results, Recommendation, Limits) and Slidev slides 7–11 + light editorial restyle (A's half)
Tool: Antigravity.
Asked for: an implementation plan and draft for A's sections of `REPORT.md` (`Results`, `Recommendation`, `Limits of the measurement`) keeping the full report within 3 pages; Slidev slides 7–11 in `docs/slides.md` with Vietnamese speaker notes; and a light-theme editorial restyle of `docs/style.css` and `docs/slides.md` without changing the content of Slides 1–7.
Kept: the Results table covering the reported run (`results/20261202-100146`), second machine (`results/20261202-111812`), and pool-size side experiment (`docs/side-pool-size.md`); Recommendation with explicit costs, failure modes, when-not-to-use criteria, and unmeasured alternatives; Limits; Slidev slides 7–11 with per-slide `.src` log paths and timed Vietnamese speaker notes (~3 min 35 s, total deck ~7 min 25 s); and the cream/teal/orange light editorial theme in `docs/style.css` + two transparent flat-vector illustrations (`docs/public/img/hero-stampede.png`, `docs/public/img/mascot-lock.png`).
Changed: added a direct excerpt from `results/20261202-100146/summary.md` on Slide 7 to ensure the talk explicitly shows real log output (rubric criterion 4), fixed Slide 8–9 bottom `.src` spacing, restyled all 11 slides to the light theme while verifying every Slide 1–7 word and every quoted number programmatically against the JSON summaries.
Rejected: nothing.
By hand: reviewed Khoa's merged REPORT half, `docs/side-pool-size.md`, and `docs/slides.md` slides 1–6; chose Vietnamese speaker notes for recording and approved the light-theme restyle plan (Option A with illustrations); reviewed the generated sections and slides in Slidev before committing on branch `a/report-and-slides`.

## 2026-12-07 — shrink `REPORT.md` by about 15%
Tool: Claude Code.
Asked for: `REPORT.md` cut by about 15% without losing what the brief requires.
Kept: a cut of 1,778 → 1,539 words (about 13.5%): repeated text removed (run counts in Held fixed, peak in-flight in Setup, `tag: null` in Limits), the Node 22 pin note folded into the Docker Hub source line, related sources merged, and the per-source "(read 2026-12-01)" replaced by one "All read 2026-12-01" line at the top of Sources. The question, the results tables, the held-fixed values, when-not-to-use and the limits keep their content. The assistant checked that the set of numbers in the file matches the committed version (none lost, none added).
Changed: two rewordings that changed a claim, not just its length. Limits said "`pg_sleep(0.05)` sleeps without using CPU", which turned our stated assumption back into a fact that the cited `pg_sleep` doc does not support: the same mistake as M2 in the fact-check entry. "Why p95 dropped" said "baseline p95 is mostly pool queueing", a conclusion the original did not state. Both were restored to the original meaning ("we assume negligible CPU"; "queued for the pool (~5 rounds of 50 ms, `poolWaitPeak = 40`)"). **How we caught it:** Khoa asked whether the changes were significant. The assistant compared its edits with the old text and found the two.
Rejected: restoring three smaller losses (about 70 words) that the assistant listed: read dates next to each source, the node-redis note that the old `SET` options shape is deprecated (only `quit()` is still mentioned), and "only `results/` and `.md` files differ" in the machines table (now "code identical to `measure-v2`"). We kept the shorter version.
By hand: Khoa asked for the cut, asked whether the changes mattered, and checked the final version.

## 2026-12-17 — submission check and `SELF_ASSESSMENT_REPORT.md` draft
Tool: Claude Code.
Asked for: whether the repo is ready to zip and submit, checked against the brief's checklist.
Kept: the finding that `SELF_ASSESSMENT_REPORT.md` was still the empty template (a missing one costs −10); the assistant's draft of it, with one evidence line per criterion and a "What we did not manage" section. The assistant's checks: repo public (`gh repo view`), working tree clean and in sync with `origin/main`, `measure-v2` pushed (`git ls-remote --tags`), the `TALK.md` link opens. For the slides, it extracted the text of `slides.pdf` and searched `results/` for every number in it: all were found except our student IDs. That check only shows each number appears in some log, not that it is quoted in the right place.
Changed: the draft listed the stale harness-core entry above ("Changed: nothing yet; waiting for A's review") as a gap. We filled that entry in from what the later entries already record and dropped the line from the self-assessment.
Rejected: nothing.
By hand: Khoa asked for the check and for this AI-LOG update. The assistant could not read the video's length; Khoa watched the recording and confirmed it is within 8 minutes with both members presenting. Khoa raised the claimed total from the draft's 88 to 90: criterion 1 to 15 (every 13–15 descriptor met, the one-difference rule checked by the harness on every run) and criterion 4 to 14 (video checked). Criterion 2 was left at 25, since a grader's run on other hardware may fall outside our reported spread.
