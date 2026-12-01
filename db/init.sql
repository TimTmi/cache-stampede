CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE TABLE IF NOT EXISTS items (
  id INT PRIMARY KEY,
  payload TEXT NOT NULL
);

INSERT INTO items (id, payload)
SELECT
  g,
  rpad('item-' || g || '-', 1024, md5(g::text))
FROM generate_series(1, 10000) AS g
ON CONFLICT (id) DO NOTHING;
