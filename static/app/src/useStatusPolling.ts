import { useEffect } from 'react';

// Schedule one read after the previous one settles. The owner pauses on errors,
// during requests and on completion. Never pass a write operation here.
export function useStatusPolling(active: boolean, read: () => void, result: unknown) {
  useEffect(() => {
    if (!active) return;
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      timer = window.setTimeout(() => {
        if (!document.hidden) read();
      }, 3000);
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [active, read, result]);
}
