// Statistics used by every reported number (contract §8).
// Percentiles are nearest-rank, so every p95/quartile is a value that was actually observed.

function sortedCopy(values) {
  if (!Array.isArray(values) || values.length === 0) throw new Error('stats: need a non-empty array');
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`stats: not a finite number: ${v}`);
  }
  return [...values].sort((a, b) => a - b);
}

// Nearest-rank percentile: the smallest value with at least p% of the data at or below it.
// For n = 200 and p = 95 this is sorted[189].
export function percentile(values, p) {
  if (!(p > 0 && p <= 100)) throw new Error(`stats: percentile must be in (0, 100], got ${p}`);
  const s = sortedCopy(values);
  return s[Math.ceil((p / 100) * s.length) - 1];
}

export const p95 = (values) => percentile(values, 95);

// Ordinary median: the middle value, or the mean of the two middle values when n is even.
export function median(values) {
  const s = sortedCopy(values);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Spread reported for a value across runs: median, min–max, and nearest-rank quartiles.
export function spread(values) {
  const s = sortedCopy(values);
  return {
    n: s.length,
    median: median(s),
    min: s[0],
    max: s[s.length - 1],
    q1: percentile(s, 25),
    q3: percentile(s, 75),
  };
}

// Per-tier hit rate over one burst's sources (contract §8).
// A failed request has source null and counts in `failed`, so the shares plus failed sum to 1.
const TIER = { l1: 'l1', l2: 'l2', 'l2-wait': 'l2', db: 'db', 'db-timeout': 'db' };

export function tierShares(sources) {
  if (!Array.isArray(sources) || sources.length === 0) throw new Error('stats: need a non-empty sources array');
  const counts = { l1: 0, l2: 0, 'l2-wait': 0, db: 0, 'db-timeout': 0, failed: 0 };
  for (const src of sources) {
    if (src === null) counts.failed++;
    else if (src in TIER) counts[src]++;
    else throw new Error(`stats: unknown source: ${src}`);
  }
  const n = sources.length;
  return {
    counts,
    shares: {
      l1: counts.l1 / n,
      l2: (counts.l2 + counts['l2-wait']) / n,
      db: (counts.db + counts['db-timeout']) / n,
      failed: counts.failed / n,
    },
  };
}
