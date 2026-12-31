import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessDenied, call, errorText, type Status } from './api';

export type Loadable<T> = {
  data?: T;
  error?: string;
  loading: boolean;
  /** Re-fetch; resolves true on success, false on failure. Safe to fire-and-forget. */
  reload: () => Promise<boolean>;
};

/** Calls a resolver and re-runs when the key or payload changes. Keeps stale data while reloading. */
export function useCall<T>(key: string | null, payload: Record<string, unknown> = {}): Loadable<T> {
  const body = JSON.stringify(payload);
  const scope = JSON.stringify([key, body]);
  const [state, setState] = useState<{ scope: string; data?: T; error?: string; loading: boolean }>(
    { scope, loading: key !== null },
  );
  const [nonce, setNonce] = useState(0);
  const waiters = useRef<Array<{ scope: string; done: (ok: boolean) => void }>>([]);
  const reload = useCallback(
    () =>
      new Promise<boolean>((done) => {
        if (key === null) {
          done(false);
          return;
        }
        waiters.current.push({ scope, done });
        setNonce((n) => n + 1);
      }),
    [key, scope],
  );

  useEffect(() => {
    // Finish obsolete refreshes on a route change. A response for one person or
    // snapshot must never complete, or populate, the next person's request.
    return () => {
      const pending = waiters.current.filter((item) => item.scope === scope);
      waiters.current = waiters.current.filter((item) => item.scope !== scope);
      pending.forEach((item) => item.done(false));
    };
  }, [scope]);

  useEffect(() => {
    if (key === null) {
      setState({ scope, loading: false });
      return;
    }
    let alive = true;
    const finish = (ok: boolean) => {
      const pending = waiters.current.filter((item) => item.scope === scope);
      waiters.current = waiters.current.filter((item) => item.scope !== scope);
      pending.forEach((item) => item.done(ok));
    };
    setState((s) => ({ scope, data: s.scope === scope ? s.data : undefined, loading: true }));
    call<T>(key, JSON.parse(body))
      .then((data) => {
        if (!alive) return;
        setState({ scope, data, loading: false });
        finish(true);
      })
      .catch((e) => {
        if (!alive) return;
        setState((s) => ({
          scope,
          data: s.scope === scope && !(e instanceof AccessDenied) ? s.data : undefined,
          error: errorText(e),
          loading: false,
        }));
        finish(false);
      });
    return () => {
      alive = false;
    };
  }, [key, body, nonce, scope]);
  if (state.scope !== scope || key === null) return { loading: key !== null, reload };
  return { data: state.data, error: state.error, loading: state.loading, reload };
}

export const useStatus = () => useCall<Status>('getStatus');

/**
 * Busy flag for an async trigger (ConfigRadar pattern). Use with Button `isLoading` /
 * `isDisabled` so the control itself shows waiting state.
 */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R> | R) {
  const [busy, setBusy] = useState(false);
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  const run = useCallback(async (...args: A) => {
    setBusy(true);
    try {
      return await latest.current(...args);
    } finally {
      setBusy(false);
    }
  }, []);
  return [run, busy] as const;
}

/** Polls a callback every `ms` while `active` is true. */
export function usePoll(active: boolean, fn: () => void, ms = 4000) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => ref.current(), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
}
