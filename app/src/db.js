import pg from 'pg';
import { config } from './config.js';
import { recordPoolWait } from './metrics.js';

const { Pool } = pg;

// Contract §3: only statement in pg_stat_statements containing "FROM items WHERE id"
const ITEM_QUERY = 'SELECT id, payload, pg_sleep($2) FROM items WHERE id = $1';

export const pool = new Pool({
  host: config.pg.host,
  port: config.pg.port,
  user: config.pg.user,
  password: config.pg.password,
  database: config.pg.database,
  max: config.pgPoolSize,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  console.error(`[${config.instance}] Postgres pool error:`, err.message);
});

let activeRequests = 0;

export async function fetchItemFromDb(id) {
  activeRequests += 1;
  // Count only requests queued because the PG_POOL_SIZE limit is actually saturated
  // (pg-pool's waitingCount briefly reports 1 even for a single query while acquiring a client).
  const queued = Math.max(0, activeRequests - config.pgPoolSize);
  recordPoolWait(queued);

  let client;
  try {
    client = await pool.connect();
    const result = await client.query(ITEM_QUERY, [id, config.queryCostMs / 1000]);
    if (result.rows.length === 0) {
      return null;
    }
    const row = result.rows[0];
    return { id: row.id, payload: row.payload };
  } finally {
    activeRequests -= 1;
    if (client) {
      client.release();
    }
  }
}

export async function checkDbHealth() {
  await pool.query('SELECT 1');
}

export async function closeDb() {
  await pool.end();
}
