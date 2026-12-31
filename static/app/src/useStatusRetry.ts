import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { useStatus } from './data';

export function useStatusRetry(status: ReturnType<typeof useStatus>) {
  const [pendingMessage, setPendingMessage] = useState<string>();
  const retryButton = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef(false);
  // A fast response can unmount the button before the reload promise settles.
  const retryRef = useCallback((button: HTMLButtonElement | null) => {
    restoreFocus.current =
      button === null &&
      retryButton.current !== null &&
      document.activeElement === retryButton.current &&
      document.hasFocus();
    retryButton.current = button;
  }, []);
  useLayoutEffect(() => {
    if (!status.data || !restoreFocus.current) return;
    restoreFocus.current = false;
    const heading = document.querySelector<HTMLElement>('h1');
    if (heading && document.hasFocus() && document.activeElement === document.body) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [status.data]);
  async function retry() {
    if (status.loading || !status.error) return;
    setPendingMessage(status.error);
    await status.reload();
  }
  return {
    message: status.error || (status.loading ? pendingMessage : undefined),
    retry,
    retryRef,
    retrying: status.loading,
  };
}
