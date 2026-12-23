export interface LruTtlCacheOptions {
  maxEntries: number;
  ttlMs: number;
  nowFn?: () => number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/**
 * Cache em memória com expiração por TTL e evicção LRU (Least Recently Used)
 * baseado na ordem de inserção nativa do `Map`.
 */
export class LruTtlCache<K, V> {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly entries = new Map<K, CacheEntry<V>>();

  constructor(options: LruTtlCacheOptions) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    this.ttlMs = Math.max(0, options.ttlMs);
    this.nowFn = options.nowFn ?? Date.now;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }

    if (entry.expiresAt <= this.nowFn()) {
      this.entries.delete(key);
      return undefined;
    }

    // Promove para MRU (mais recentemente usado)
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  has(key: K): boolean {
    const entry = this.entries.get(key);
    if (!entry) {
      return false;
    }
    if (entry.expiresAt <= this.nowFn()) {
      this.entries.delete(key);
      return false;
    }
    return true;
  }

  set(key: K, value: V, customTtlMs?: number): void {
    const effectiveTtl = customTtlMs ?? this.ttlMs;
    if (effectiveTtl <= 0) {
      this.entries.delete(key);
      return;
    }

    const now = this.nowFn();
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }

    this.entries.set(key, {
      value,
      expiresAt: now + effectiveTtl,
    });

    if (this.entries.size > this.maxEntries) {
      this.pruneExpired(now);
    }

    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) {
        break;
      }
      this.entries.delete(oldest.value);
    }
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  pruneExpired(now = this.nowFn()): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}
