export const metrics = {
  l1Hits: 0,
  l2Hits: 0,
  l2WaitHits: 0,
  dbQueries: 0,
  dbTimeoutQueries: 0,
  lockAcquired: 0,
  lockWaits: 0,
  lockTimeouts: 0,
  poolWaitPeak: 0,
};

export function recordPoolWait(waitingCount) {
  if (waitingCount > metrics.poolWaitPeak) {
    metrics.poolWaitPeak = waitingCount;
  }
}

export function resetMetrics() {
  metrics.l1Hits = 0;
  metrics.l2Hits = 0;
  metrics.l2WaitHits = 0;
  metrics.dbQueries = 0;
  metrics.dbTimeoutQueries = 0;
  metrics.lockAcquired = 0;
  metrics.lockWaits = 0;
  metrics.lockTimeouts = 0;
  metrics.poolWaitPeak = 0;
}

export function snapshotMetrics() {
  return { ...metrics };
}
