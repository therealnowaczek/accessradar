import { useLayoutEffect, useRef } from 'react';

// ADS motion.duration.long and motion.easing.out.practical for Web Animations.
// Animate the new value once, without remounting the frame or any controls.
export function useOnboardingMotion(state: string | number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node?.animate || !window.matchMedia) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) return;
    const animation = node.animate(
      [
        { opacity: 0, transform: 'translateY(4%)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 250, easing: 'cubic-bezier(0.4, 1, 0.6, 1)' },
    );
    const cancel = () => animation.cancel();
    reduced.addEventListener('change', cancel);
    return () => {
      reduced.removeEventListener('change', cancel);
      cancel();
    };
  }, [state]);
  return ref;
}
