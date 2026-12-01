// HTTP client for the 4 app instances, on node:http with an explicit connection limit,
// so all 200 burst requests really hold a socket at the same time (contract §7 step 4).
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { APP_HOST, CONCURRENCY } from './config.js';

export function createClient() {
  // maxSockets is per origin (host:port); one instance gets 50 burst requests, so 200 is ample.
  const agent = new http.Agent({ keepAlive: true, maxSockets: CONCURRENCY });
  let inFlight = 0;
  let peakInFlight = 0;

  // Resolves {status, headers, body, ms}; rejects only on a network error.
  // ms runs from handing the request to the agent until the full body has arrived.
  function request(port, method, path) {
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      let holdsSocket = false;
      const release = () => {
        if (holdsSocket) { holdsSocket = false; inFlight--; }
      };
      const req = http.request({ host: APP_HOST, port, method, path, agent }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const ms = performance.now() - t0;
          release();
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8'), ms });
        });
        res.on('error', (err) => { release(); reject(err); });
      });
      req.on('socket', () => {
        holdsSocket = true;
        inFlight++;
        if (inFlight > peakInFlight) peakInFlight = inFlight;
      });
      req.on('error', (err) => { release(); reject(err); });
      req.end();
    });
  }

  async function json(port, method, path, expectStatus = 200) {
    const res = await request(port, method, path);
    if (res.status !== expectStatus) {
      throw new Error(`${method} :${port}${path} → ${res.status} (expected ${expectStatus}): ${res.body}`);
    }
    return res.body ? JSON.parse(res.body) : null;
  }

  return {
    request,
    json,
    resetPeak() { peakInFlight = inFlight; },
    get peakInFlight() { return peakInFlight; },
    destroy() { agent.destroy(); },
  };
}
