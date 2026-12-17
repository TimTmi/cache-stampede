# Self-assessment — Seminar C5

Submitted by:
- 23127228 — Phạm Văn Minh
- 23127395 — Trần Anh Khoa

Total we claim: 90 / 100

| Criterion | Max | We claim | Evidence |
|---|---|---|---|
| 1. Question & baseline | 15 | 15 | `REPORT.md` §Question (change = Redis refill lock, metrics = Postgres queries per expiry and burst p95 in ms); §Baseline and change and §Held fixed: only `REFILL_LOCK` differs, checked by the harness on all 4 instances before every run (`config` in each `results/*/meta.json`); cold state of both tiers checked before every burst (§Held fixed, `coldCheck` in `run-*.jsonl`) |
| 2. Measurement re-runs | 30 | 25 | `README.md` §Quick start (fresh clone → `git checkout measure-v2` → `npm ci` → `docker compose up` → `npm run measure`); 10 runs per mode, median `[min, max]` + IQR in `results/20261202-100146/summary.md`; raw `run-*.jsonl` of every reported run, index in `results/README.md`; every number on `slides.pdf` is found in `results/`; re-run from a fresh clone on a second machine, `results/20261202-111812` (AI-LOG, PR #18 entry). Not claimed in full: second-machine p95 lies outside our reported spread (see below) |
| 3. Findings & recommendation | 20 | 18 | `REPORT.md` §Results (199 queries saved, p95 −198.5 ms, paired ABAB deltas) and the pool-size explanation (`docs/side-pool-size.md`); §Recommendation: costs, failure modes, "When NOT to use it", unmeasured alternatives; §Limits of the measurement |
| 4. The talk | 15 | 14 | `TALK.md` (unlisted YouTube); opens with the question, shows the `summary.md` log, headline number with unit and spread, ends with the recommendation; both members present; slide sources listed on each results slide of `slides.pdf` |
| 5. Sources & facts | 10 | 9 | `REPORT.md` §Sources, read 2026-12-01, official docs / release notes / npm registry only; quotes and the fact-check list in `docs/sources.md`; wrong facts caught and fixed (AI-LOG, M1–M4 fact-check entry) |
| 6. `AI-LOG.md` | 10 | 9 | 21 dated entries with Tool / Asked for / Kept / Changed / Rejected / By hand; assistant mistakes caught: guessed Docker image tags (rejected, checked against Docker Hub), "L1 share is 0 by construction" (rejected after the real app showed late L1 hits), `poolWaitPeak` miscount, deprecated `SET` `PX` option, missing tag step in the README |

## What we did not manage

- **Second machine outside our spread.** On a Windows 10 / Docker Desktop laptop (`results/20261202-111812`), absolute p95 (403.7 ms baseline, 224.2 ms lock) is outside the ranges we report for the main machine, and the baseline stampede was partial (161.5 queries, not 200). The direction and size of the effect agree (lock = 1 query, p95 about 180–200 ms lower), and `REPORT.md` §Limits says so. A grader on different hardware will likely see different absolute p95 values.
- **Steady-state hit rate not measured.** Hit rate per tier is measured over the expiry burst only, where L1 is 0% by design; we did not measure L1/L2 hit rate under mixed keys and real TTL expiry.
- **One side-run setting not in a log.** The `pool = 50` side run raised Postgres `max_connections` to 300 through a Compose override that `meta.json` does not record (stated in §Limits).
- **Alternatives not measured.** Per-instance singleflight, probabilistic early expiration and stale-while-revalidate are named in the recommendation but not measured.
- **Missed the class vote.** We turned in after the last vote (Dec 13).

## What we would do differently

Run the second machine before freezing the reported numbers, and report spread across machines, not only within one. Record every config override (like `max_connections`) in `meta.json` from the start, instead of explaining it in the report.
