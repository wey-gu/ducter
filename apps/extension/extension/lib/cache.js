/**
 * Persistent LRU + TTL cache backed by chrome.storage.local (or injectable adapter for tests).
 * Keeps storage safely bounded under Chrome's 10MB quota while surviving side panel close,
 * tab switches, Service Worker sleep, and full browser restarts.
 */

import { STORAGE_KEYS } from './types.js';

export const CACHE_INDEX_KEY = 'nmem_tutor_cache_idx_v2';

export const CACHE_TTL_BY_KIND = Object.freeze({
  nmem: 6 * 60 * 60 * 1000,         // 6 hours
  guide: 7 * 24 * 60 * 60 * 1000,   // 7 days
  comment: 7 * 24 * 60 * 60 * 1000, // 7 days
  trans: 7 * 24 * 60 * 60 * 1000,   // 7 days
  link: 7 * 24 * 60 * 60 * 1000,    // 7 days
  bro: 7 * 24 * 60 * 60 * 1000,     // 7 days
  sel: 7 * 24 * 60 * 60 * 1000,     // 7 days
  skill: 3 * 24 * 60 * 60 * 1000,   // 3 days
  default: 7 * 24 * 60 * 60 * 1000,
});

export const DEFAULT_MAX_ENTRIES = 120;
export const DEFAULT_MAX_BYTES = 4 * 1024 * 1024; // 4 MB budget

function estimateBytes(obj) {
  try {
    return JSON.stringify(obj).length * 2;
  } catch {
    return 1024;
  }
}

function defaultChromeAdapter() {
  return {
    get: (keys) => chrome.storage.local.get(keys),
    set: (items) => chrome.storage.local.set(items),
    remove: (keys) => chrome.storage.local.remove(keys),
  };
}

export function createPersistentCache({
  adapter = null,
  maxEntries = DEFAULT_MAX_ENTRIES,
  maxBytes = DEFAULT_MAX_BYTES,
  nowFn = () => Date.now(),
} = {}) {
  const store = adapter || defaultChromeAdapter();
  let stats = { hits: 0, misses: 0 };

  function toFullKey(key) {
    return `${STORAGE_KEYS.CACHE_PREFIX}${key}`;
  }

  async function readIndex() {
    const res = await store.get(CACHE_INDEX_KEY);
    const idx = res?.[CACHE_INDEX_KEY];
    return idx && typeof idx === 'object' ? { ...idx } : {};
  }

  async function writeIndex(index) {
    await store.set({ [CACHE_INDEX_KEY]: index });
  }

  async function get(key, { kind = 'default' } = {}) {
    const fullKey = toFullKey(key);
    const res = await store.get(fullKey);
    const entry = res?.[fullKey];
    if (!entry) {
      stats.misses += 1;
      return null;
    }
    const now = nowFn();
    const ttl = entry.ttlMs || CACHE_TTL_BY_KIND[entry.kind || kind] || CACHE_TTL_BY_KIND.default;
    if (now - (entry.savedAt || 0) > ttl) {
      await remove(key);
      stats.misses += 1;
      return null;
    }
    stats.hits += 1;
    const idx = await readIndex();
    if (idx[key] && now - (idx[key].lastAccessAt || 0) > 5 * 60 * 1000) {
      idx[key].lastAccessAt = now;
      await writeIndex(idx).catch(() => {});
    }
    return entry.value;
  }

  async function set(key, value, { kind = 'default', ttlMs = 0 } = {}) {
    const fullKey = toFullKey(key);
    const now = nowFn();
    const effectiveTtl = ttlMs || CACHE_TTL_BY_KIND[kind] || CACHE_TTL_BY_KIND.default;
    const record = { savedAt: now, kind, ttlMs: effectiveTtl, value };
    const bytes = estimateBytes(record);

    const idx = await readIndex();
    idx[key] = { savedAt: now, lastAccessAt: now, bytes, kind, ttlMs: effectiveTtl };

    const toRemoveKeys = [];
    for (const [k, meta] of Object.entries(idx)) {
      if (k === key) continue;
      const metaTtl = meta.ttlMs || CACHE_TTL_BY_KIND[meta.kind] || CACHE_TTL_BY_KIND.default;
      if (now - (meta.savedAt || 0) > metaTtl) {
        toRemoveKeys.push(k);
        delete idx[k];
      }
    }

    const totalBytesOf = () => Object.values(idx).reduce((sum, m) => sum + (m.bytes || 0), 0);
    let entriesList = Object.entries(idx).filter(([k]) => k !== key);
    if (entriesList.length + 1 > maxEntries || totalBytesOf() > maxBytes) {
      entriesList.sort((a, b) => (a[1].lastAccessAt || a[1].savedAt || 0) - (b[1].lastAccessAt || b[1].savedAt || 0));
      while (entriesList.length && (entriesList.length + 1 > maxEntries || totalBytesOf() > maxBytes)) {
        const [evictKey] = entriesList.shift();
        delete idx[evictKey];
        toRemoveKeys.push(evictKey);
      }
    }

    if (toRemoveKeys.length) {
      await store.remove(toRemoveKeys.map(toFullKey));
    }

    await store.set({
      [fullKey]: record,
      [CACHE_INDEX_KEY]: idx,
    });
  }

  async function remove(key) {
    const fullKey = toFullKey(key);
    const idx = await readIndex();
    delete idx[key];
    await store.remove([fullKey]);
    await writeIndex(idx);
  }

  async function clear() {
    const all = await store.get(null);
    const keys = Object.keys(all || {}).filter(
      (k) => k.startsWith(STORAGE_KEYS.CACHE_PREFIX) || k === CACHE_INDEX_KEY
    );
    if (keys.length) {
      await store.remove(keys);
    }
    stats = { hits: 0, misses: 0 };
    return keys.filter((k) => k.startsWith(STORAGE_KEYS.CACHE_PREFIX)).length;
  }

  async function getStats() {
    const idx = await readIndex();
    const entries = Object.values(idx);
    const totalBytes = entries.reduce((sum, m) => sum + (m.bytes || 0), 0);
    return {
      entries: entries.length,
      totalBytes,
      totalKB: Math.round(totalBytes / 1024),
      hits: stats.hits,
      misses: stats.misses,
    };
  }

  return { get, set, remove, clear, getStats };
}
