/**
 * The last answer of each console endpoint, so a page opens on what it showed
 * last time and updates in place, instead of starting empty on every visit.
 *
 * Memory serves moving between pages; localStorage serves the next launch.
 * Every page that uses it shows how old its data is.
 */

const PREFIX = "ultron.cache.v1.";
const memory = new Map<string, unknown>();

export function recall<T>(key: string | undefined): T | null {
  if (!key) return null;
  if (memory.has(key)) return memory.get(key) as T;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const value = JSON.parse(raw) as T;
    memory.set(key, value);
    return value;
  } catch {
    return null;
  }
}

/** `persist: false` keeps a large answer out of localStorage. */
export function remember(key: string | undefined, value: unknown, persist = true): void {
  if (!key) return;
  memory.set(key, value);
  if (!persist) return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the page still has the copy in memory */
  }
}
