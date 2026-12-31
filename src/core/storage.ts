// Tiny persistence layer. Everything goes through here so the backing store
// (localStorage today) can be swapped for Supabase/Firebase without touching UI.

const PREFIX = 'neonstrike:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    return typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)
      ? { ...fallback, ...parsed }
      : parsed;
  } catch {
    return fallback;
  }
}

export function save<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* private mode / quota: game keeps working in memory */
  }
}

export function uid(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Minimal observable store. */
export class Store<T extends object> {
  private subs = new Set<(v: T) => void>();
  constructor(private key: string, public value: T) {
    this.value = load(key, value);
  }
  set(patch: Partial<T>) {
    this.value = { ...this.value, ...patch };
    save(this.key, this.value);
    this.subs.forEach((f) => f(this.value));
  }
  subscribe(f: (v: T) => void) {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }
}
