// Forge focuses its iframe between pointerdown and click. Refresh only when the
// page becomes visible again or is restored from the browser's back/forward cache.
export function watchOnboardingReturn(
  reload: () => Promise<boolean>,
  page: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
  host: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
) {
  let pending = false;
  const resume = () => {
    if (page.hidden || pending) return;
    pending = true;
    void reload().finally(() => {
      pending = false;
    });
  };
  const restore = (event: PageTransitionEvent) => {
    if (event.persisted) resume();
  };
  page.addEventListener('visibilitychange', resume);
  host.addEventListener('pageshow', restore);
  return () => {
    page.removeEventListener('visibilitychange', resume);
    host.removeEventListener('pageshow', restore);
  };
}
