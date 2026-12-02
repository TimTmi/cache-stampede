# Seminar C5 — plan for two people, start to finish

Written Fri 2026-11-27. Sources: `brief-and-rubric-consolidated.md` (`brief-and-rubric.md` wins if they disagree), `ai-log-template.md`, `self-assessment-report-template.pdf`, and the current state of `repo/` (stubs only, remote `git@github.com:TimTmi/cache-stampede.git`).

**Roles** (swap them if you like, but keep the split, because the work is cut along an interface):
- **A = Phạm Văn Minh (23127228): system under test.** Docker Compose, Postgres seed, the Node app with L1 + L2, the Redis lock, metrics and admin endpoints.
- **B = Trần Anh Khoa (23127395): measurement.** Load generator, burst procedure, stats, `results/` writer, `npm run measure`, and fact-checking sources.

Both of you will write the report and slides, record the talk, and handle red-team work. **Each person reviews every PR the other opens.** That review is how both of you come to know the whole study before the lecturer picks one of you at random.

---

## 0. Decisions to make now (kickoff, Fri Nov 27, ~1 h together)

### 0.1 Turn-in date → **Sun Dec 6, 22:00** (fallback: Sun Dec 13, 22:00)

| Option | Verdict |
|---|---|
| Sun Nov 29 | No. That leaves 2 days, which isn't enough for 5+ clean runs, a talk and a fresh-clone test. |
| **Sun Dec 6** | **Target.** 9 days of work. You enter the Dec 11 vote, red-team pairing happens Mon Dec 7, and our issue is due Mon Dec 14. If you slip, Dec 13 is still open. |
| Sun Dec 13 | Fallback only. It's the last vote, and the red-team deadline lands right before the final deadline. |
| after Dec 13 | No. You'd miss the vote, which the brief says we're entering. |

### 0.2 Interface contract (write it into `repo/docs/contract.md` at kickoff)

This contract is what lets A and B work in parallel from day 1. B builds against a stub server that follows it, and A builds the real thing.

**Services (docker-compose):** `postgres`, `redis`, `app1`–`app4` (one image, host ports 3001–3004). Every service gets fixed `cpus`/`mem_limit`. Pin images to exact tags (e.g. `postgres:17.x`, `redis:7.x.y`, `node:22.x`), and check each tag on Docker Hub or in the release notes, never from memory.

**App HTTP API (each instance):**

| Endpoint | Returns / does |
|---|---|
| `GET /item/:id` | `{id, payload, source}` where `source ∈ "l1" \| "l2" \| "db"` (also in header `x-cache-source`) |
| `GET /metrics` | `{l1Hits, l2Hits, dbQueries, lockAcquired, lockWaits, lockTimeouts}` since the last reset |
| `POST /admin/reset-metrics` | zeroes the counters |
| `POST /admin/evict/:id` | removes the key from **this instance's L1** |
| `GET /admin/state/:id` | `{inL1: bool}`, used for the cold-state check before each burst |
| `GET /health` | 200 once connected to Redis and Postgres |

**Mode switch:** env var `REFILL_LOCK=0|1`. This env var is **the only difference** between baseline and change. Containers are recreated for every run, so both modes start from fresh processes and get the same warm-up.

**Read path (both modes):** L1 hit → return. L1 miss → L2 `GET` → hit: fill L1, return. L2 miss → *refill* (below) → fill L2 (TTL) and L1 (TTL) → return.

**Refill, baseline (`REFILL_LOCK=0`):** query Postgres directly.
**Refill, change (`REFILL_LOCK=1`):**
1. Try `SET lock:item:<id> <token> NX PX <lockTtl>`.
2. If you get the lock: query Postgres, write L2, then release it with a compare-and-delete Lua script (only delete if the value is still your token).
3. If you don't get it: poll L2 every `<pollMs>` until it's filled or `<waitMax>` has passed. On timeout, fall back to Postgres and count `lockTimeouts`.

**Do NOT add in-process request coalescing ("singleflight") in either mode.** It would be a second change. Mention it as an alternative in the recommendation instead (see §5).

**Postgres:** table `items(id int primary key, payload text)`, seeded with a fixed dataset (e.g. 10,000 rows × ~1 KB, generated deterministically). The hot key is one fixed id. The item query includes a fixed simulated cost (e.g. `pg_sleep(0.05)`) so the stampede is visible. Enable `pg_stat_statements` (`shared_preload_libraries`) so query counts come from **the database itself**, not only from our own counters. Fix the `pg` pool size per instance.

**Values to freeze after the pilot (§2, day 4).** These go into `REPORT.md` → Held fixed: L1 TTL, L2 TTL, lockTtl, pollMs, waitMax, simulated query cost, pool size, container limits, dataset size, hot key id, concurrency 200 (50 per instance), warm-up bursts, measured bursts per run, number of runs, pause between bursts.

### 0.3 Burst procedure and stats (B owns them, but agree on them now, before seeing any numbers)

**One burst = one simulated hot-key expiry:**
1. `POST /admin/evict/<hot>` on all 4 instances, then `DEL item:<hot>` in Redis.
2. **Cold check:** `GET /admin/state` on all 4 must return `inL1:false`, and Redis `EXISTS` must return 0. Log `coldCheck: true|false`. If the check fails, abort the burst. This answers the "warm cache" red-team finding in advance.
3. Reset metrics on all 4 and snapshot `pg_stat_statements.calls` for the item query.
4. Release 200 requests at once (a promise barrier), round-robin over the 4 instances (50 each). Time each request client-side with `performance.now()`.
5. When all 200 are done: collect `/metrics` from all 4, compute the `pg_stat_statements` delta, write one JSON line per burst (all 200 latencies + sources + counters).

**Per burst:** `dbQueries` (from `pg_stat_statements`, cross-checked against the sum of the app counters; log both), `p95` over exactly those 200 latencies (nearest-rank; a failed request counts as infinitely slow, see contract §8), and the share of requests served from L1, L2 and DB (this is the hit rate per tier; burst window only, so L1 = 0 by construction, see contract §8).
**Per run:** the median of each value over the measured bursts. Warm-up bursts are logged but flagged `warmup:true` and left out.
**Report:** median across runs, with spread = min–max (also the IQR if you have ≥8 runs). Plan for **10 runs per mode** (≥5 is the minimum). Order the runs **ABAB…** so drift on the machine hits both modes equally.
**Headline shape:** "baseline N → lock M Postgres queries per expiry; p95 +X ms (median of 10 runs, range a–b)". A negative p95 cost, or no gain at all, is a valid result. Don't tune it away.

**Runtime budget:** default `npm run measure` should finish in **≤ 10 min**, so graders actually run it all the way. Allow `RUNS=` / `BURSTS=` env overrides, but the defaults = the values you report.

---

## 1. Dependency graph

```
Kickoff (contract + stats defs) ─┬─► A: compose + seed ─► A: app L1/L2 + metrics ─► A: lock ─┐
                                 │                                                         ├─► Integration ─► Pilot + freeze ─► Full runs ─► Fresh-clone test
                                 ├─► B: stub server ─► B: burst runner + stats + results ──┘                        │              │
                                 │                                                                                   │              ├─► REPORT numbers ─► Slides ─► Talk recording
                                 └─► B: fact-check list (versions, APIs) ─────────────────────► Sources section ─────┘              │
                                                                                                                                    └─► SELF_ASSESSMENT ─► zip + submit + FB post
AI-LOG: both, continuously ──────────────────────────────────────────────────────────────────────────────────────────────────────────►
```

**Critical path:** contract → A's app + lock → integration → pilot/freeze → full runs → REPORT numbers → slides → recording → submit.
**Off the critical path (fill gaps with these):** fact-checking, README, REPORT setup/held-fixed text, slide skeleton, AI-LOG.

**Freeze rule:** once full runs start, **no code change** to the app or the harness. Any change after that means re-running everything, because every number in REPORT must come from the frozen code. Tag the commit `measure-v1`, and record the tag and commit hash in each results folder. *(Dec 2: the frozen tag is now `measure-v2`; `measure-v1` predates the fact-check fixes. See contract §6.)*

---

## 2a. Revised schedule (Tue Dec 1): started 4 days late, still aiming for Sun Dec 6

The contract (`repo/docs/contract.md`) was written Dec 1. The table below replaces §2 until the Wed Dec 2 gate. If the gate fails, use §2 shifted one week (target Dec 13).

| Day | A (Minh) | B (Khoa) | Together / gate |
|---|---|---|---|
| **Tue Dec 1** | Compose (pinned tags, limits, healthchecks, `pg_stat_statements`) + seed + app with `REFILL_LOCK=0` path, metrics, admin endpoints | Stub app per contract; burst runner (evict → cold check → barrier → collect); stats module + tests | Both review and merge the contract PR first |
| **Wed Dec 1** | Lock path + a test showing that 2 concurrent refills give 1 DB query; README prerequisites | `measure.js` orchestration (recreate apps per run, ABAB, write `results/`), `summarize.js`; start the fact-check list | **Evening gate:** real end-to-end run with coldCheck all true, baseline > 1 query, lock ≈ 1, app counter = `pg_stat_statements`. **If it fails → switch to Dec 13 now.** |
| **Thu Dec 1** | Pilot (morning) → freeze values → tag `measure-v1` → full runs (10/mode) | Fresh-clone run on B's machine; REPORT setup / held fixed / sources | Compare the two machines |
| **Fri Dec 1** | REPORT results, recommendation, limits; results-half of the slides | Question/setup/method half of the slides; log slide | Number trace + one timed rehearsal |
| **Sat Dec 2** | — | — | Record, `TALK.md`, `slides.pdf`, AI-LOG, SELF_ASSESSMENT |
| **Sun Dec 2** | — | — | Final fresh clone, make the repo public, zip, submit, FB post (aim for 18:00) |

There is no slack left. Any slip past the Wed gate moves the date to Dec 13. Don't try to squeeze it.

## 2. Day-by-day schedule (original, target: Sun Dec 6)

| Day | A (Minh) | B (Khoa) | Together / gate |
|---|---|---|---|
| **Fri Nov 27** | — | — | Kickoff: §0.1–0.3, write `docs/contract.md`, register the decision in the repo. Set up branches (`a/*`, `b/*` → PR into `main`). Start AI-LOG entries. |
| **Sat Nov 28** | `docker-compose.yml` (postgres+redis, pinned tags, limits, healthchecks, `pg_stat_statements`), deterministic seed script, `package.json` skeleton with `npm run measure` placeholder | Stub app (fake `/item` with random latency + fake `/metrics` per contract), burst runner skeleton (barrier, round-robin, timing), JSONL writer | — |
| **Sun Nov 29** | Node app: L1 (plain `Map` + expiry timestamps, no extra package), L2 via the Redis client, Postgres via `pg`, metrics + admin endpoints, `REFILL_LOCK=0` path working; 4 instances in compose | Stats module (nearest-rank p95, median, min–max, IQR) + unit tests on known arrays; cold-check step; `pg_stat_statements` snapshot/delta; start the **fact-check list** (every version/API we use → official URL) | Evening: each person reviews the other's PR |
| **Mon Nov 30** | Lock path (`SET NX PX`, Lua release, poll/timeout/fallback), `lockTimeouts` counter; a small test showing that two concurrent refills → 1 DB query | `scripts/measure.js` orchestration: compose up --build, wait healthy, per run recreate the app containers with the mode, warm-up, bursts, write `results/<timestamp>/run-XX-<mode>.jsonl` + `meta.json` (git hash, machine info, all fixed values) | **Integration gate:** first real end-to-end run. Must show: coldCheck all true; baseline dbQueries > 1; lock dbQueries ≈ 1; the app counter matches `pg_stat_statements` |
| **Tue Dec 1** | Fix integration bugs; README steps for Docker/Node prerequisites | `summarize.js`: reads a results folder → prints the table, writes `summary.md` + `summary.json` (every number REPORT will quote); `npm run summarize` re-computes from logs without Docker | **Pilot + freeze:** 2–3 short runs; pick the values in §0.2 so the default run takes ≤10 min and the baseline stampede shows clearly. Write the values into `meta.json` and the REPORT held-fixed list. **Tag `measure-v1`.** |
| **Wed Dec 2** | Full measurement on A's machine (10 runs/mode), commit `results/` | **Fresh-clone test** on B's machine: follow only the README, run `npm run measure`, commit that results folder too (gives a second-machine number for the limits section) | Compare the two machines. If they disagree beyond the spread, explain why in the Limits section *before* graders find it. Any README gap → fix README only (not code). |
| **Thu Dec 3** | REPORT: Results, Recommendation (incl. when **not** to use the lock), Limits | REPORT: line-1 repo link, Setup (versions, machine, data, load), Baseline/change, Held fixed, Sources (with read dates) | Evening: swap and review each other's sections. Check REPORT is ≤3 pages (render to PDF to check). |
| **Fri Dec 4** | Slides: results + recommendation half | Slides: question, setup, method half; one slide showing the log / a terminal run | **Number trace:** go through every number on the slides and in REPORT and tick it against `summary.md` or a JSONL file. Rehearse once with a timer. |
| **Sat Dec 5** | — | — | **Record the talk** (≤8 min; both speak; open with the question, show the run/log, headline number + unit + spread, end with the recommendation). Upload unlisted and test the link in a private window. Fill `TALK.md`. Export `slides.pdf`. Finish AI-LOG. Draft `SELF_ASSESSMENT_REPORT.md` (score criterion 4 on the recording; give timestamps). |
| **Sun Dec 6** | — | — | Morning: final fresh clone of the **public** repo → README → `npm run summarize` matches REPORT. Make the repo public. Zip **with `.git`** → `23127228-23127395_<total>.zip` (total = table total). One member submits from their `@student.hcmus.edu.vn` account. FB post in **AWAD FIT HCMUS**, starting `#AWADSeminar23KTPM1`: title, question, headline number, talk link. **All done by 22:00; aim for 18:00.** |

**Slack in the plan:** Thu–Fri writing can absorb a one-day slip in measurement. If integration is still broken on **Wed Dec 2 evening**, switch to the Dec 13 fallback right away rather than rushing. Shift every row by one week and use the extra time well (more runs, a second machine).

---

## 3. After turn-in

| When | What | Who |
|---|---|---|
| Mon Dec 7 | Red-team pairing announced. Clone their repo, follow their README, run their measure command. | Both run it (two machines = stronger evidence); B writes the issue |
| by **Thu Dec 10** (deadline Mon Dec 14, 22:00) | Open **one** issue titled `[red-team] 23127228-23127395`: the command we ran, our numbers next to theirs, ≥1 finding with evidence (baseline differs in >1 thing, warm cache, <5 runs, a slide number in no log, a source that doesn't support the claim). **Missing this = −10.** | B drafts, A reviews |
| Mon Dec 7 → | Watch our repo for the issue filed against us. Answer it. If it finds a real mistake, prepare a correction slide labelled as such (allowed in the live talk). Don't rewrite the submitted results. | A |
| Tue Dec 8 22:00 / Wed Dec 9 | Vote counted / presenters announced. | — |
| Wed Dec 9 → Fri Dec 11 | If picked: stretch to a 10-min live version (same slides + correction slide if any). **Q&A drill: each person answers questions on the other's half** (lock release race, why `pg_stat_statements`, why the p95 window is the burst, what changes on another machine). If picked but unable to present → tell the lecturer at once. | Both |
| If not picked | The post stays in later votes until Dec 13. Nothing else to do. | — |

---

## 4. Fact-check list (B starts on Sun Nov 29, A adds to it as code lands)

Every one of these needs an **official URL and the date read** in REPORT → Sources. Assistants get these wrong, and any mismatch you catch is an AI-LOG entry.

- Node.js version used and its release line status (LTS / Current) → nodejs.org release schedule / changelog
- Redis server version (exact image tag) → Redis release notes / Docker Hub official image
- PostgreSQL version (exact image tag) → postgresql.org release notes / versioning policy
- Every npm package and exact version (`pg`, the Redis client, anything else) → the package's npm page / GitHub releases. Commit `package-lock.json`.
- Redis `SET … NX PX` semantics and the compare-and-delete release pattern → redis.io command docs (and the distributed-lock page, incl. its single-instance caveats)
- `pg_stat_statements` setup and the `calls` column → postgresql.org docs for the version used
- `pg_sleep` → postgresql.org docs
- node-postgres `Pool`: the `max` option, its default, and that requests queue when every client is busy → node-postgres.com docs. The whole overload model depends on this. Also Postgres `max_connections` default → postgresql.org docs
- Docker Compose resource-limit keys actually being applied outside Swarm → docs.docker.com Compose spec (verify with `docker stats` during a run)
- Node fetch / undici connection limits used by the load generator (so 200 requests really are concurrent) → nodejs.org / undici docs. Verify by logging peak concurrent in-flight requests.

---

## 5. Content checklist for REPORT.md (≤3 pages) and the slides

- **Line 1:** `https://github.com/TimTmi/cache-stampede`
- **Question** (as decided). **Setup:** versions, machine (CPU, RAM, OS, Docker version), dataset, load shape.
- **Baseline vs change:** one sentence each + "`REFILL_LOCK` is the only difference".
- **Held fixed:** the full list of frozen values from §0.2, plus the procedure for getting a cold state.
- **Results table:** queries/expiry, p95 ms, L1/L2/DB share over the burst window (one sentence on why L1 = 0), each as median [min–max] over N runs, both modes; second-machine row from the fresh-clone run. Point each number at its file under `results/`.
- **Cost of the lock:** p95 delta, extra Redis round-trips per request, code complexity (lines added, failure modes: lock holder crashes → waiters wait until `waitMax`/`lockTtl`).
- **When NOT to use it:** cheap queries (a stampede costs little), low concurrency on a key, single instance (a JS-level singleflight does the same job without Redis), latency-critical paths where waiting on a lock is worse than extra DB load, keys that are never hot. **Alternative not measured:** per-instance singleflight (caps the stampede at 4 queries with no Redis lock), early/probabilistic refresh, stale-while-revalidate.
- **Limits:** expiry is *simulated* by deleting from both tiers (a real TTL expiry has L1s expiring at different times); one machine, all containers sharing the CPU; synthetic query cost; pool size and `pollMs`/`waitMax` strongly shape both numbers; 200-request burst only, no steady-state traffic, so no steady-state hit rate (L1 = 0 in the burst window by construction); results on another machine (cite the fresh-clone run).
- **Sources:** §4 list, each as "fact — URL (read YYYY-MM-DD)".

Slides: ~8 slides for 8 min. Question → setup diagram → method/cold check → **headline number** (big, with unit + spread) → per-tier hit rate → cost → when not to use → recommendation. Every number on a slide has a small `results/...` path under it. Each person presents about half.

---

## 6. AI-LOG.md and SELF_ASSESSMENT — keep them as you go

- **AI-LOG:** each person adds an entry **the same day** they use an assistant (format from `ai-log-template.md`: Tool / Asked for / Kept / Changed / Rejected / By hand). First, fill in the TODOs of the existing 2026-11-26 entry. Aim for real *Rejected* lines and **at least one caught mistake**, e.g. a wrong version or API from the assistant (from §4), or a harness bug that would have measured the wrong thing (a warm L1, requests that weren't actually concurrent, p95 over the wrong window). Note *how* you caught it (the cold check failed, `pg_stat_statements` disagreed with the app counter, the docs said otherwise).
- **SELF_ASSESSMENT_REPORT.md** (Sat Dec 5): one row per criterion, evidence = a file / REPORT section / `results/` path / recording timestamp. Score honestly: ±10 costs nothing, over-claiming by 11+ costs 3–10. Write a frank "What we did not manage" and "What we would do differently". Table total = zip name total.

---

## 7. Risks and what you do about them

| Risk | Mitigation |
|---|---|
| Graders' run disagrees with our logs → they score their run | Fresh-clone run on a second machine; container CPU limits; report the spread honestly; explain machine sensitivity in Limits; keep the default runtime short so they finish it |
| Warm cache / L1 not cold → red-team finding | Cold check per burst, logged; abort the burst on failure |
| The 200 requests aren't actually concurrent (client connection limit) | Log peak in-flight requests; set the client agent's connection limit explicitly |
| Query count comes only from our own code | `pg_stat_statements` delta is the primary number; the app counter is the cross-check |
| Baseline differs in more than one thing | One env var; same image; containers recreated for both modes; ABAB order |
| A number on a slide isn't in any log | Every number comes from `summary.md`; trace pass on Fri Dec 4 |
| Code changes after measuring | Freeze rule + `measure-v2` tag + git hash in `meta.json` |
| One person can't answer a question on the other's half | Cross-review every PR; Q&A drill before the live talk |
| A schedule slip | Decide on Wed Dec 2 evening; fall back to Dec 13 |
| Forgetting the red-team issue (−10) | Calendar reminder for Thu Dec 10; hard deadline Mon Dec 14, 22:00 |
