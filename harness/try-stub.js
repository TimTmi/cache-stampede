// THROWAWAY: drive the burst runner against the stub, one short run per mode.
// Usage: node harness/try-stub.js   (writes nothing; prints one line per burst)
import { createClient } from './client.js';
import { runBurst } from './burst.js';
import { startStub } from './stub.js';
import { burstP95, tierShares } from './stats.js';
import { WARMUP_BURSTS } from './config.js';

const BURSTS = 3;

for (const [run, mode] of [[1, 'baseline'], [2, 'lock']]) {
  const stub = await startStub({ refillLock: mode === 'lock' });
  const client = createClient();
  const log = (line) => { if (line.coldCheck === false) console.log('  cold check FAILED', line); };
  try {
    for (let burst = 1; burst <= WARMUP_BURSTS + BURSTS; burst++) {
      const warmup = burst <= WARMUP_BURSTS;
      const r = await runBurst({ client, backend: stub.backend, run, mode, burst, warmup, log });
      const { shares } = tierShares(r.sources);
      console.log(`${mode.padEnd(8)} burst ${burst}${warmup ? ' (warm-up)' : '          '}`
        + ` pg=${r.dbQueriesPg} app=${r.dbQueriesApp} mismatch=${r.countMismatch} failed=${r.failed}`
        + ` peakInFlight=${r.peakInFlight} p95=${burstP95(r.latenciesMs, r.sources).toFixed(1)}ms`
        + ` l1=${shares.l1} l2=${shares.l2} db=${shares.db}`);
    }
  } finally {
    client.destroy();
    await stub.close();
  }
}
