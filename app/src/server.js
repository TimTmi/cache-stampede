import http from 'node:http';
import { config, toPublicConfig } from './config.js';
import { checkDbHealth, closeDb } from './db.js';
import { evictL1, hasValidL1 } from './l1.js';
import { resetMetrics, snapshotMetrics } from './metrics.js';
import { checkRedisHealth, closeRedis, connectRedis } from './redis.js';
import { getItem } from './service.js';

function sendJson(res, statusCode, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function sendNoContent(res) {
  res.writeHead(204);
  res.end();
}

function parsePositiveId(raw) {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number.parseInt(raw, 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function handleRequest(req, res) {
  const method = req.method || 'GET';
  const url = new URL(req.url || '/', 'http://localhost');
  const { pathname } = url;

  if (method === 'GET' && pathname === '/health') {
    try {
      await Promise.all([checkRedisHealth(), checkDbHealth()]);
      sendJson(res, 200, { ok: true, instance: config.instance });
    } catch (err) {
      sendJson(res, 503, { ok: false, error: err.message });
    }
    return;
  }

  if (method === 'GET' && pathname === '/metrics') {
    sendJson(res, 200, snapshotMetrics());
    return;
  }

  if (method === 'POST' && pathname === '/admin/reset-metrics') {
    resetMetrics();
    sendNoContent(res);
    return;
  }

  if (method === 'GET' && pathname === '/admin/config') {
    sendJson(res, 200, toPublicConfig());
    return;
  }

  const evictMatch = pathname.match(/^\/admin\/evict\/([^/]+)$/);
  if (method === 'POST' && evictMatch) {
    const id = parsePositiveId(evictMatch[1]);
    if (id === null) {
      sendJson(res, 404, { error: 'Invalid id' });
      return;
    }
    evictL1(id);
    sendNoContent(res);
    return;
  }

  const stateMatch = pathname.match(/^\/admin\/state\/([^/]+)$/);
  if (method === 'GET' && stateMatch) {
    const id = parsePositiveId(stateMatch[1]);
    if (id === null) {
      sendJson(res, 404, { error: 'Invalid id' });
      return;
    }
    sendJson(res, 200, { inL1: hasValidL1(id) });
    return;
  }

  const itemMatch = pathname.match(/^\/item\/([^/]+)$/);
  if (method === 'GET' && itemMatch) {
    const id = parsePositiveId(itemMatch[1]);
    if (id === null) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    try {
      const result = await getItem(id);
      if (result === null) {
        sendJson(res, 404, { error: 'Not found' });
        return;
      }
      sendJson(res, 200, result, { 'x-cache-source': result.source });
    } catch (err) {
      const status = err.statusCode || 500;
      sendJson(res, status, { error: err.message });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error(`[${config.instance}] Unhandled error:`, err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message });
    } else {
      res.end();
    }
  });
});

async function start() {
  await connectRedis();
  server.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[${config.instance}] listening on :${config.port} (REFILL_LOCK=${config.refillLock}, PG_POOL_SIZE=${config.pgPoolSize})`,
    );
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[${config.instance}] received ${signal}, shutting down...`);
  server.close(async () => {
    await Promise.allSettled([closeRedis(), closeDb()]);
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start().catch((err) => {
  console.error(`[${config.instance}] startup failed:`, err);
  process.exit(1);
});
