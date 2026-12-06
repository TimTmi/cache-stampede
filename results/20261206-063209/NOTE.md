# Side experiment, not the reported run

`PG_POOL_SIZE=50` per instance instead of the frozen 10 (contract §6). Everything else as in the reported run: tag `measure-v2`, clean, machine A, 10 runs per mode. Postgres also ran with `max_connections=300` from an extra Compose file (not recorded in `meta.json`; the file is in `docs/side-pool-size.md`).

Why and what it shows: `docs/side-pool-size.md`. The reported run is `results/20261202-100146`.
