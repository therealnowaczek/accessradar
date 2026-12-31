import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { WithSnapshot } from './api';
import type { Loadable } from './data';
import { t } from './i18n';

export function useDetailRetry<T>(result: Loadable<WithSnapshot<T>>, title: string) {
  const [pending, setPending] = useState<{ title: string; message: string }>();
  const button = useRef<HTMLButtonElement | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const retryRef = useCallback((node: HTMLButtonElement | null) => {
    const previous = button.current;
    if (!node && previous && document.activeElement === previous && document.hasFocus()) {
      target.current = previous.closest<HTMLElement>('[data-ar-panel-body]');
    }
    button.current = node;
  }, []);
  const data = result.data?.data;
  useLayoutEffect(() => {
    const panel = target.current;
    target.current = null;
    if (
      data &&
      panel?.isConnected &&
      document.hasFocus() &&
      document.activeElement === document.body
    ) {
      panel.focus({ preventScroll: true });
    }
  }, [data]);
  if (data) return;
  const feedback = result.error
    ? { title, message: result.error }
    : result.loading
      ? pending
      : result.data
        ? { title: t('snapshots.snapshotUnavailable'), message: t('server.takeASnapshotFirst') }
        : undefined;
  if (!feedback) return;
  return {
    ...feedback,
    retryRef,
    retrying: result.loading,
    retry: async () => {
      if (result.loading) return;
      setPending(feedback);
      await result.reload();
      setPending(undefined);
    },
  };
}
