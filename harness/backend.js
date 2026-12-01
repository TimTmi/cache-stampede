// What the harness reads and writes directly in Redis and Postgres (contract §7).
import { createClient } from 'redis';
import pg from 'pg';
import { REDIS_URL, DATABASE_URL } from './config.js';

// The item query is the only statement whose normalized text contains this (contract §3).
// Passed as a parameter so this snapshot query's own text never matches it.
const ITEM_QUERY_PATTERN = '%FROM items WHERE id%';

export async function connectBackend() {
  const redis = createClient({ url: REDIS_URL });
  await redis.connect();
  const db = new pg.Client({ connectionString: DATABASE_URL });
  await db.connect();

  return {
    async expireL2(id) {
      await redis.del([`item:${id}`, `lock:item:${id}`]);
    },
    async l2Exists(id) {
      return (await redis.exists(`item:${id}`)) === 1;
    },
    // Total executions of the item query in this database, from Postgres itself.
    async dbCalls() {
      const { rows } = await db.query(
        `SELECT coalesce(sum(calls), 0)::bigint AS calls
           FROM pg_stat_statements
          WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
            AND query LIKE $1`,
        [ITEM_QUERY_PATTERN],
      );
      return Number(rows[0].calls);
    },
    async close() {
      await Promise.allSettled([redis.close(), db.end()]);
    },
  };
}
