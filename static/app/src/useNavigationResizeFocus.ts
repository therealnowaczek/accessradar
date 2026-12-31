import { useEffect } from 'react';

const compactButton = '.admin-nav-compact button';
const desktopButton = 'aside button[aria-controls][aria-expanded]';

// The old control can be hidden by CSS or removed before the media event arrives.
export function useNavigationResizeFocus() {
  useEffect(() => {
    if (!window.matchMedia) return;
    const compact = window.matchMedia('(max-width: 1023px)');
    let owner: Element | null = null;
    let frame = 0;
    function remember(event: FocusEvent) {
      const node = event.target;
      owner =
        node instanceof Element &&
        (node.closest('aside nav, aside button[aria-controls], .admin-nav-compact button') ||
          node.closest('[aria-modal]')?.querySelector('[data-radrly-navigation-panel]'))
          ? node
          : null;
    }
    function resize() {
      if (!owner) return;
      const previous = owner;
      const deadline = performance.now() + 1000;
      cancelAnimationFrame(frame);
      function restore() {
        if (!document.hasFocus() || owner !== previous) return;
        const active = document.activeElement;
        if (active !== document.body && active !== previous) return;
        const target = Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            compact.matches ? compactButton : desktopButton,
          ),
        ).find((button) => !button.disabled && button.getClientRects().length);
        if (!target || document.querySelector('[data-radrly-navigation-panel]')) {
          if (performance.now() < deadline) frame = requestAnimationFrame(restore);
          return;
        }
        target.focus({ preventScroll: true });
      }
      frame = requestAnimationFrame(restore);
    }
    document.addEventListener('focusin', remember);
    compact.addEventListener('change', resize);
    return () => {
      cancelAnimationFrame(frame);
      compact.removeEventListener('change', resize);
      document.removeEventListener('focusin', remember);
    };
  }, []);
}
