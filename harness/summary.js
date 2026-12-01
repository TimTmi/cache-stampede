// Turns one results folder (meta + burst lines) into every number REPORT and slides may quote
// (contract §8). Pure: no I/O, so it is unit-tested and re-runnable without Docker.
import { burstP95, median, spread, tierShares } from './stats.js';

const MODES = ['baseline', 'lock'];
const LOCK_FOR = { baseline: 0, lock: 1 };

// Per-burst values. Each run's value is the median of these over its measured bursts.
const METRICS = {
  dbQueries: (r) => r.dbQueriesPg,
  p95Ms: (r) => burstP95(r.latenciesMs, r.sources),
  failed: (r) => r.failed,
  l1Share: (r) => tierShares(r.sources).shares.l1,
  l2Share: (r) => tierShares(r.sources).shares.l2,
  dbShare: (r) => tierShares(r.sources).shares.db,
  l2WaitCount: (r) => tierShares(r.sources).counts['l2-wait'],
  dbTimeoutCount: (r) => tierShares(r.sources).counts['db-timeout'],
  lockAcquired: (r) => sumApps(r, 'lockAcquired'),
  lockWaits: (r) => sumApps(r, 'lockWaits'),
  lockTimeouts: (r) => sumApps(r, 'lockTimeouts'),
  poolWaitPeak: (r) => Math.max(...Object.values(r.metrics).map((m) => m.poolWaitPeak)),
};
const sumApps = (r, key) => Object.values(r.metrics).reduce((s, m) => s + m[key], 0);
const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v, k)]));

// Every instance in a run must report that run's mode, and all runs must agree on everything else.
function configsDifferOnlyInMode(metaRuns) {
  const strip = ({ instance, refillLock, ...rest }) => JSON.stringify(rest);
  let ref = null;
  for (const run of metaRuns) {
    for (const c of Object.values(run.configs ?? {})) {
      if (c.refillLock !== LOCK_FOR[run.mode]) return false;
      ref ??= strip(c);
      if (strip(c) !== ref) return false;
    }
  }
  return ref !== null;
}

export function summarize(meta, lines) {
  const finished = meta.runs.filter((r) => r.finishedAt);
  const finishedIds = new Set(finished.map((r) => r.run));
  const coldFailures = lines.filter((l) => l.coldCheck === false);
  const bursts = lines.filter((l) => l.coldCheck === true);
  const measured = bursts.filter((l) => !l.warmup && finishedIds.has(l.run));

  // One row per finished run: the median of each metric over its measured bursts.
  const perRun = finished.map(({ run, mode }) => {
    const rows = measured.filter((l) => l.run === run);
    if (rows.some((l) => l.mode !== mode)) throw new Error(`run ${run}: lines disagree on mode`);
    if (rows.length === 0) throw new Error(`run ${run}: finished but has no measured bursts`);
    return {
      run, mode, bursts: rows.length,
      failedTotal: rows.reduce((s, l) => s + l.failed, 0),
      ...mapValues(METRICS, (fn) => median(rows.map(fn))),
    };
  });

  const modes = Object.fromEntries(MODES.map((mode) => {
    const runs = perRun.filter((r) => r.mode === mode);
    return [mode, runs.length === 0 ? null : {
      runs: runs.length,
      failedTotal: runs.reduce((s, r) => s + r.failedTotal, 0),
      ...mapValues(METRICS, (_, key) => spread(runs.map((r) => r[key]))),
    }];
  }));

  // ABAB: baseline run 2k-1 is paired with lock run 2k, its neighbour in time.
  const pairs = [];
  for (const base of perRun.filter((r) => r.mode === 'baseline')) {
    const lock = perRun.find((r) => r.run === base.run + 1 && r.mode === 'lock');
    if (lock) pairs.push({ runs: [base.run, lock.run], queriesSaved: base.dbQueries - lock.dbQueries, p95AddedMs: lock.p95Ms - base.p95Ms });
  }
  const p95Finite = pairs.every((p) => Number.isFinite(p.p95AddedMs));
  const paired = {
    pairs: pairs.length,
    queriesSaved: pairs.length ? spread(pairs.map((p) => p.queriesSaved)) : null,
    // A pair with p95 = ∞ (>5% failed) has no p95 cost to report: the failures are the finding.
    p95AddedMs: pairs.length && p95Finite ? spread(pairs.map((p) => p.p95AddedMs)) : null,
    perPair: pairs,
  };

  return {
    meta: {
      startedAt: meta.startedAt, status: meta.status, git: meta.git, machine: meta.machine,
      images: meta.images, harness: meta.harness,
    },
    modes,
    paired,
    perRun,
    checks: {
      runsExcluded: meta.runs.filter((r) => !r.finishedAt).map((r) => r.run),
      coldCheckFailures: coldFailures.length,
      countMismatchBursts: measured.filter((l) => l.countMismatch).length,
      measuredBursts: measured.length,
      minPeakInFlight: measured.length ? Math.min(...measured.map((l) => l.peakInFlight)) : null,
      configsDifferOnlyInMode: configsDifferOnlyInMode(finished),
      p95PairsFinite: p95Finite,
    },
  };
}

// ---- summary.md --------------------------------------------------------------------------

const num = (v, d) => (v === Infinity ? '∞' : v === -Infinity ? '−∞' : Number.isInteger(v) ? String(v) : v.toFixed(d));
const pct = (v) => `${(v * 100).toFixed(1)}%`;
const signed = (v, d) => (v > 0 ? '+' : '') + num(v, d);

function cell(s, fmt, showIqr) {
  if (!s) return '—';
  const base = `${fmt(s.median)} [${fmt(s.min)}, ${fmt(s.max)}]`;
  return showIqr ? `${base} (IQR ${fmt(s.q1)}, ${fmt(s.q3)})` : base;
}

export function toMarkdown(summary, dirLabel) {
  const { meta, modes, paired, perRun, checks } = summary;
  const b = modes.baseline;
  const l = modes.lock;
  const n = Math.min(b?.runs ?? 0, l?.runs ?? 0);
  const iqr = n >= 8; // plan §0.3: IQR only once there are ≥ 8 runs
  const ms = (v) => num(v, 1);
  const q = (v) => num(v, 1);
  const row = (label, key, fmt) => `| ${label} | ${cell(b?.[key], fmt, iqr)} | ${cell(l?.[key], fmt, iqr)} |`;
  const g = meta.git ?? {};
  const m = meta.machine ?? {};
  const h = meta.harness ?? {};

  return [
    `# Summary — ${dirLabel}`,
    '',
    `Commit \`${g.commit?.slice(0, 7) ?? '?'}\`${g.tag ? ` (tag \`${g.tag}\`)` : ' (no tag)'}${g.dirty ? ', **dirty tree**' : ''} · status: ${meta.status}`,
    `Machine: ${m.cpuModel}, ${m.cpuCount} CPUs, ${m.totalMemGiB} GiB · ${m.os} · Docker ${m.docker}, Compose ${m.compose}`,
    `Load: ${b?.runs ?? 0} baseline + ${l?.runs ?? 0} lock runs (ABAB), ${h.BURSTS} measured + ${h.WARMUP_BURSTS} warm-up bursts per run, ${h.CONCURRENCY} concurrent requests per burst.`,
    '',
    `Each cell: median across runs [min, max]${iqr ? ' (IQR q1, q3)' : ''}. A run's value is the median over its measured bursts; warm-up bursts are left out.`,
    '',
    '## Headline',
    '',
    '| | baseline (`REFILL_LOCK=0`) | lock (`REFILL_LOCK=1`) |',
    '|---|---|---|',
    row('Postgres queries per expiry (`pg_stat_statements`)', 'dbQueries', q),
    row('p95 latency of the burst, ms', 'p95Ms', ms),
    `| Failed requests, total over all measured bursts | ${b?.failedTotal ?? '—'} | ${l?.failedTotal ?? '—'} |`,
    '',
    `Paired by ABAB neighbours (lock run − the baseline run just before it), ${paired.pairs} pairs:`,
    '',
    `- Queries saved per expiry: **${cell(paired.queriesSaved, q, iqr)}**`,
    `- p95 added by the lock: **${paired.p95AddedMs ? cell(paired.p95AddedMs, (v) => signed(v, 1), iqr) + ' ms' : 'not computed (p95 is ∞ in some run: more than 5% of requests failed)'}**`,
    ...((b?.failedTotal || l?.failedTotal)
      ? ['', `**Warning:** ${b?.failedTotal ?? 0} baseline and ${l?.failedTotal ?? 0} lock requests failed. A failed request makes no query, so failures inflate "queries saved".`]
      : []),
    '',
    '## Hit rate per tier (burst window, share of the 200 requests)',
    '',
    'Every L1 is empty when a measured burst starts (contract §8), so L1 is expected to be 0 in both modes.',
    '',
    '| | baseline | lock |',
    '|---|---|---|',
    row('L1', 'l1Share', pct),
    row('L2 (`l2` + `l2-wait`)', 'l2Share', pct),
    row('DB (`db` + `db-timeout`)', 'dbShare', pct),
    row('… of which `l2-wait` (requests)', 'l2WaitCount', q),
    row('… of which `db-timeout` (requests)', 'dbTimeoutCount', q),
    '',
    '## Lock and pool counters (per burst, summed over the 4 instances)',
    '',
    '| | baseline | lock |',
    '|---|---|---|',
    row('`lockAcquired`', 'lockAcquired', q),
    row('`lockWaits`', 'lockWaits', q),
    row('`lockTimeouts`', 'lockTimeouts', q),
    row('`poolWaitPeak` (busiest instance)', 'poolWaitPeak', q),
    '',
    '## Checks',
    '',
    `- Cold-check failures (bursts retried): ${checks.coldCheckFailures}`,
    `- Bursts where \`pg_stat_statements\` ≠ app counter: ${checks.countMismatchBursts} of ${checks.measuredBursts}`,
    `- Lowest peak in-flight requests: ${checks.minPeakInFlight} (target ${h.CONCURRENCY})`,
    `- All instances in all runs differ only in \`REFILL_LOCK\`: ${checks.configsDifferOnlyInMode ? 'yes' : '**NO**'}`,
    `- Unfinished runs left out: ${checks.runsExcluded.length ? checks.runsExcluded.join(', ') : 'none'}`,
    '',
    '## Per run',
    '',
    '| run | mode | bursts | queries | p95 ms | L2 | DB | failed |',
    '|---|---|---|---|---|---|---|---|',
    ...perRun.map((r) => `| ${r.run} | ${r.mode} | ${r.bursts} | ${q(r.dbQueries)} | ${ms(r.p95Ms)} | ${pct(r.l2Share)} | ${pct(r.dbShare)} | ${r.failedTotal} |`),
    '',
  ].join('\n');
}

// JSON has no Infinity; keep it visible instead of turning it into null.
export const toJson = (summary) => JSON.stringify(summary, (_, v) => (v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v), 2) + '\n';
