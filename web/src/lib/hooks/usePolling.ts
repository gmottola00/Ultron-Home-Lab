import { useCallback, useEffect, useRef, useState } from "react";
import { recall, remember } from "../cache";

export interface Polled<T> {
  data: T | null;
  /** The most recent failure, cleared by the next success. */
  error: string | null;
  /** True only before the first response — background refreshes don't flash. */
  loading: boolean;
  /** True while any request is in flight, for a subtle spinner. */
  refreshing: boolean;
  /** Fetch now, telling the server to skip its own cache where it has one. */
  refresh: () => void;
}

interface Options<T> {
  /** Open on the last answer stored under this name. Must change with `key`. */
  cache?: string;
  /** Keep the stored answer in memory only: for the large ones. */
  memoryOnly?: boolean;
  /** Milliseconds until an early second look, when the answer says a newer one is on its way. */
  again?: (data: T) => number | null;
}

/**
 * Fetch on mount, then every `intervalMs`, until unmounted.
 *
 * The console's one data-loading primitive. It pauses while the browser tab is
 * hidden and catches up when it is shown again, and a failed refresh keeps the
 * last good data and sets `error` — a flaky upstream should not blank the
 * page. Pass `intervalMs = 0` to fetch once. Changing `key` (e.g. the selected
 * pod) refetches immediately and discards stale responses from the previous key.
 */
export function usePolling<T>(
  fetcher: (force: boolean) => Promise<T>,
  intervalMs: number,
  key: unknown = null,
  options: Options<T> = {},
): Polled<T> {
  const [data, setData] = useState<T | null>(() => recall<T>(options.cache));
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const generation = useRef(0);
  const loadedAt = useRef(0);
  const second = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback((force = false) => {
    const mine = generation.current;
    const { cache, memoryOnly } = optionsRef.current;
    loadedAt.current = Date.now();
    clearTimeout(second.current);
    setRefreshing(true);
    fetcherRef
      .current(force)
      .then((value) => {
        remember(cache, value, !memoryOnly);
        if (mine !== generation.current) return;
        setData(value);
        setError(null);
        const wait = optionsRef.current.again?.(value);
        if (wait) second.current = setTimeout(load, wait);
      })
      .catch((reason: unknown) => {
        if (mine !== generation.current) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => mine === generation.current && setRefreshing(false));
  }, []);

  useEffect(() => {
    generation.current += 1;
    setData(recall<T>(optionsRef.current.cache));
    setError(null);
    load();

    const stop = () => {
      // Whatever is still in flight belongs to a page or a key that is gone.
      generation.current += 1;
      clearTimeout(second.current);
    };
    if (!intervalMs) return stop;

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, intervalMs);
    // A phone coming back from the lock screen should not wait for the next tick.
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - loadedAt.current >= intervalMs) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, intervalMs, key]);

  const refresh = useCallback(() => load(true), [load]);
  return { data, error, loading: data === null && error === null, refreshing, refresh };
}
