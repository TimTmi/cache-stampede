// `npm run measure`: the whole measurement in one command (contract §1, §7, §8).
// Builds the app image, starts Postgres + Redis, then for each run (ABAB…) recreates
// app1–app4 with REFILL_LOCK set by the mode, checks every instance runs that mode,
// and runs WARMUP_BURSTS + BURSTS bursts, writing one JSONL line per burst under
// results/<UTC yyyymmdd-hhmmss>/. Ends by running scripts/summarize.js on that folder.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  APP_PORTS, BURSTS, COLD_RETRIES, CONCURRENCY, HOT_ID, PAUSE_MS, RUNS, WARMUP_BURSTS,
} from '../harness/config.js';
import { connectBackend } from '../harness/backend.js';
import { createClient } from '../harness/client.js';
import { runBurst } from '../harness/burst.js';
import { burstP95, tierShares } from '../harness/stats.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APPS = APP_PORTS.map((_, i) => `app${i + 1}`);
const MODES = { baseline: '0', lock: '1' }; // mode → REFILL_LOCK, the one difference

const sh = (cmd, args, env) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: env ?? process.env }).trim();
const shOr = (fallback, cmd, args) => { try { return sh(cmd, args); } catch { return fallback; } };
const compose = (args, env) => {
  const r = spawnSync('docker', ['compose', ...args], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], env: env ?? process.env });
  if (r.status !== 0) throw new Error(`docker compose ${args.join(' ')} exited with ${r.status ?? r.signal}`);
};

function utcStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

// Taken before anything is written, so this run's own results/ folder can't mark it dirty.
function gitInfo() {
  return {
    commit: shOr(null, 'git', ['rev-parse', 'HEAD']),
    tag: shOr(null, 'git', ['describe', '--tags', '--exact-match', 'HEAD']),
    dirty: shOr('?', 'git', ['status', '--porcelain', '--', '.', ':(exclude)results']) !== '',
  };
}

function machineInfo() {
  const cpus = os.cpus();
  return {
    cpuModel: cpus[0]?.model ?? null,
    cpuCount: cpus.length,
    totalMemGiB: +(os.totalmem() / 2 ** 30).toFixed(1),
    os: `${os.type()} ${os.release()} (${os.platform()}/${os.arch()})`,
    docker: shOr(null, 'docker', ['version', '--format', '{{.Server.Version}}']),
    compose: shOr(null, 'docker', ['compose', 'version', '--short']),
    nodeHarness: process.version,
  };
}

function imageInfo() {
  const from = readFileSync(path.join(ROOT, 'app/Dockerfile'), 'utf8').match(/^FROM\s+(\S+)/m)?.[1] ?? null;
  return { services: shOr('', 'docker', ['compose', 'config', '--images']).split('\n').filter(Boolean), appBase: from };
}

// Every instance must run the requested mode, and all 4 must agree on everything else.
async function checkConfigs(client, mode) {
  const configs = await Promise.all(APP_PORTS.map((port) => client.json(port, 'GET', '/admin/config')));
  const strip = ({ instance, ...rest }) => JSON.stringify(rest);
  configs.forEach((c, i) => {
    if (String(c.refillLock) !== MODES[mode]) throw new Error(`${APPS[i]} has refillLock=${c.refillLock}, expected ${MODES[mode]} for ${mode}`);
    if (strip(c) !== strip(configs[0])) throw new Error(`${APPS[i]} config differs from app1: ${JSON.stringify(c)}`);
  });
  return Object.fromEntries(configs.map((c, i) => [APPS[i], c]));
}

function progressLine(r) {
  const p95 = burstP95(r.latenciesMs, r.sources);
  const { shares } = tierShares(r.sources);
  return `  burst ${String(r.burst).padStart(2)}${r.warmup ? ' warm-up' : '        '}`
    + ` pg=${r.dbQueriesPg} app=${r.dbQueriesApp}${r.countMismatch ? ' MISMATCH' : ''}`
    + ` failed=${r.failed} inFlight=${r.peakInFlight}`
    + ` p95=${Number.isFinite(p95) ? p95.toFixed(1) + 'ms' : '∞'}`
    + ` l1=${shares.l1.toFixed(2)} l2=${shares.l2.toFixed(2)} db=${shares.db.toFixed(2)}`;
}

async function main() {
  const startedAt = new Date();
  const dir = path.join(ROOT, 'results', utcStamp(startedAt));
  const meta = {
    startedAt: startedAt.toISOString(),
    finishedAt: null,
    status: 'running',
    git: gitInfo(),
    machine: machineInfo(),
    images: imageInfo(),
    harness: { HOT_ID, CONCURRENCY, APP_PORTS, WARMUP_BURSTS, BURSTS, RUNS, PAUSE_MS, COLD_RETRIES, order: 'ABAB' },
    runs: [],
  };
  mkdirSync(dir, { recursive: true });
  const saveMeta = () => writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  saveMeta();
  console.log(`results → ${path.relative(ROOT, dir)}  (commit ${meta.git.commit?.slice(0, 7)}${meta.git.dirty ? ', DIRTY' : ''})`);
  console.log(`${RUNS} runs per mode, ABAB…; ${WARMUP_BURSTS} warm-up + ${BURSTS} measured bursts per run\n`);

  let backend = null;
  try {
    compose(['build', APPS[0]]); // one image for all 4 instances
    compose(['up', '-d', '--wait', 'postgres', 'redis']);
    backend = await connectBackend();

    for (let run = 1; run <= 2 * RUNS; run++) {
      const mode = run % 2 === 1 ? 'baseline' : 'lock';
      const file = `run-${String(run).padStart(2, '0')}-${mode}.jsonl`;
      const entry = { run, mode, file, startedAt: new Date().toISOString(), configs: null, finishedAt: null };
      meta.runs.push(entry);
      saveMeta();
      console.log(`run ${run}/${2 * RUNS} ${mode} (REFILL_LOCK=${MODES[mode]})`);

      // Fresh processes for every run: same image, only REFILL_LOCK differs.
      compose(['up', '-d', '--wait', '--force-recreate', '--no-deps', ...APPS], { ...process.env, REFILL_LOCK: MODES[mode] });

      const client = createClient(); // new sockets: the old containers are gone
      try {
        entry.configs = await checkConfigs(client, mode);
        saveMeta();
        const log = (line) => appendFileSync(path.join(dir, file), JSON.stringify(line) + '\n');
        for (let burst = 1; burst <= WARMUP_BURSTS + BURSTS; burst++) {
          const warmup = burst <= WARMUP_BURSTS;
          const record = await runBurst({ client, backend, run, mode, burst, warmup, log });
          console.log(progressLine(record));
          await sleep(PAUSE_MS);
        }
      } finally {
        client.destroy();
      }
      entry.finishedAt = new Date().toISOString();
      saveMeta();
    }
    meta.status = 'complete';
  } catch (err) {
    meta.status = `aborted: ${err.message}`;
    throw err;
  } finally {
    meta.finishedAt = new Date().toISOString();
    saveMeta();
    await backend?.close();
  }

  console.log(`\nall runs done → ${path.relative(ROOT, dir)}\n`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/summarize.js'), dir], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) process.exitCode = r.status ?? 1;
}

main().catch((err) => {
  console.error(`\nmeasure failed: ${err.message}`);
  process.exitCode = 1;
});
