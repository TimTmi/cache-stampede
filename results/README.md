# Results

Each folder is one `npm run measure`, named by its UTC start time (`meta.json` → `startedAt`).
It holds the raw logs (`run-NN-<mode>.jsonl`), `meta.json` and the summary (`summary.md`, `summary.json`).
Rebuild a summary without Docker: `npm run summarize -- results/<folder>`.

| Folder | What | Machine | Code |
|---|---|---|---|
| `20261202-100146` | **Reported run**: the numbers in `REPORT.md` | A: Khoa, Linux | tag `measure-v2`, clean |
| `20261202-111812` | Second machine (contract §6 values unchanged) | B: Minh, Windows 10 + Docker Desktop | `main` at `aec80c1`, same code as `measure-v2` |
| `20261206-063209` | Side experiment: `PG_POOL_SIZE=50`, `max_connections=300` | A | tag `measure-v2`, clean |
| `20261206-063652` | Side experiment: `PG_POOL_SIZE=17` | A | tag `measure-v2`, clean |
| `20261206-064110` | Side experiment: `PG_POOL_SIZE=13` | A | tag `measure-v2`, clean |

The side experiments are explained in `docs/side-pool-size.md`; each of those folders also has a `NOTE.md`.
