const store = new Map();

export function getL1(id) {
  const entry = store.get(id);
  if (!entry) {
    return null;
  }
  if (Date.now() >= entry.expiresAt) {
    store.delete(id);
    return null;
  }
  return entry.value;
}

export function setL1(id, value, ttlMs) {
  store.set(id, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function evictL1(id) {
  store.delete(id);
}

export function hasValidL1(id) {
  const entry = store.get(id);
  if (!entry) {
    return false;
  }
  if (Date.now() >= entry.expiresAt) {
    store.delete(id);
    return false;
  }
  return true;
}
