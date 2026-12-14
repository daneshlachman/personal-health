// Stale data is fine: it's shown at once and a fresh fetch always overwrites it. A long
// lifetime means the app still opens with data after a night or a weekend, while the
// backend wakes up (it's off at night, see deploy-backend.yml).
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function getCached(key) {
  try {
    const raw = localStorage.getItem(`cache:${key}`);
    if (!raw) return null;
    const { data, ts } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL_MS) return null;
    return data;
  } catch {
    return null;
  }
}

export function setCache(key, data) {
  try {
    localStorage.setItem(`cache:${key}`, JSON.stringify({ data, ts: Date.now() }));
  } catch {
    // Storage full — silently skip
  }
}

// Drops expired entries: per-date keys (whoop-details-<date>, nutrition_<date>, …) are
// otherwise never read again and would slowly fill localStorage. Run once at startup.
export function pruneCache() {
  try {
    const now = Date.now();
    const toDelete = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("cache:")) continue;
      let ts = 0;
      try { ts = JSON.parse(localStorage.getItem(k)).ts || 0; } catch { /* unreadable: drop */ }
      if (now - ts > CACHE_TTL_MS) toDelete.push(k);
    }
    toDelete.forEach(k => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export function invalidateCachePrefix(prefix) {
  try {
    const toDelete = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`cache:${prefix}`)) toDelete.push(k);
    }
    toDelete.forEach(k => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

// JSON of a successful response; an error status rejects, so error bodies are never cached
export function fetchJson(url) {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  });
}

/**
 * Fetch with stale-while-revalidate.
 * - Calls onData(cached) immediately if cache exists.
 * - Always fires the real fetch; calls onData(fresh) when it arrives.
 * - Returns the fetch promise (settles after onData/onError), e.g. to clear a spinner.
 */
export function cachedFetch(url, key, onData, onError) {
  const cached = getCached(key);
  if (cached != null) onData(cached);

  return fetchJson(url)
    .then((data) => {
      setCache(key, data);
      onData(data);
    })
    .catch(onError || console.error);
}
