// THROWAWAY: a fake of the 4 app instances (contract §4–5) plus a matching fake backend,
// so the harness can be built before the real app exists. Delete after the Wed Dec 2 gate.
// Shared in-memory L2 + lock + DB counter; per-instance L1 and counters.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { APP_PORTS } from './config.js';

export async function startStub({ refillLock, queryCostMs = 50, pollMs = 10, waitMaxMs = 2000 }) {
  const l2 = new Map();
  const locks = new Set();
  let dbCalls = 0;

  const queryDb = async (id) => { await sleep(queryCostMs); dbCalls++; return { id, payload: `item-${id}` }; };

  const servers = APP_PORTS.map((port, idx) => {
    const l1 = new Map();
    const zero = () => ({ l1Hits: 0, l2Hits: 0, l2WaitHits: 0, dbQueries: 0, dbTimeoutQueries: 0,
      lockAcquired: 0, lockWaits: 0, lockTimeouts: 0, poolWaitPeak: 0 });
    let m = zero();

    async function read(id) {
      if (l1.has(id)) { m.l1Hits++; return 'l1'; }
      if (l2.has(id)) { l1.set(id, l2.get(id)); m.l2Hits++; return 'l2'; }
      if (!refillLock) { const v = await queryDb(id); l2.set(id, v); l1.set(id, v); m.dbQueries++; return 'db'; }
      if (!locks.has(id)) {
        locks.add(id); m.lockAcquired++;
        const v = await queryDb(id); l2.set(id, v); locks.delete(id); l1.set(id, v); m.dbQueries++; return 'db';
      }
      m.lockWaits++;
      for (const end = Date.now() + waitMaxMs; Date.now() < end;) {
        await sleep(pollMs);
        if (l2.has(id)) { l1.set(id, l2.get(id)); m.l2WaitHits++; return 'l2-wait'; }
      }
      m.lockTimeouts++;
      const v = await queryDb(id); l2.set(id, v); l1.set(id, v); m.dbTimeoutQueries++; return 'db-timeout';
    }

    const server = http.createServer(async (req, res) => {
      const send = (status, body, headers = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(body === undefined ? '' : JSON.stringify(body));
      };
      const [, a, b, c] = req.url.split('/');
      if (req.method === 'GET' && a === 'item') {
        const id = Number(b);
        const source = await read(id);
        return send(200, { id, payload: `item-${id}`, source }, { 'x-cache-source': source });
      }
      if (req.method === 'GET' && a === 'metrics') return send(200, m);
      if (req.method === 'POST' && a === 'admin' && b === 'reset-metrics') { m = zero(); return send(204); }
      if (req.method === 'POST' && a === 'admin' && b === 'evict') { l1.delete(Number(c)); return send(204); }
      if (req.method === 'GET' && a === 'admin' && b === 'state') return send(200, { inL1: l1.has(Number(c)) });
      if (req.method === 'GET' && a === 'admin' && b === 'config') return send(200, { instance: idx + 1, refillLock, queryCostMs });
      if (req.method === 'GET' && a === 'health') return send(200, { ok: true });
      send(404, { error: 'not found' });
    });
    return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
  });

  const listening = await Promise.all(servers);
  return {
    backend: {
      async expireL2(id) { l2.delete(id); locks.delete(id); },
      async l2Exists(id) { return l2.has(id); },
      async dbCalls() { return dbCalls; },
      async close() {},
    },
    async close() {
      await Promise.all(listening.map((s) => { s.closeAllConnections(); return new Promise((r) => s.close(r)); }));
    },
  };
}
