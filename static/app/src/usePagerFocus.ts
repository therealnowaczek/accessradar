import { useLayoutEffect, useRef } from 'react';

// Keep keyboard navigation inside the initiating pager when its arrow is disabled.
export function usePagerFocus(page: number) {
  const pending = useRef<{ pager: HTMLElement; origin: HTMLElement; target: number } | null>(null);
  useLayoutEffect(() => {
    const move = pending.current;
    pending.current = null;
    if (!move || move.target !== page || !document.hasFocus()) return;
    const { pager, origin } = move;
    if (document.activeElement !== document.body && document.activeElement !== origin) return;
    if (origin.isConnected && !origin.matches(':disabled, [aria-disabled="true"]')) return;
    const destination =
      pager.querySelector<HTMLElement>('button[aria-current="page"]') ??
      pager.querySelector<HTMLElement>('button:enabled:not([aria-disabled="true"])');
    destination?.focus();
  }, [page]);
  return (target: number) => {
    const origin = document.activeElement;
    const pager = origin?.closest<HTMLElement>('nav, [data-table-pager]');
    pending.current =
      target !== page && origin instanceof HTMLElement && pager ? { origin, pager, target } : null;
  };
}
