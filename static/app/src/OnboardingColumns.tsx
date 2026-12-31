import type { ReactNode } from 'react';
import { Box } from '@atlaskit/primitives/compiled/box';
import { cssMap } from '@atlaskit/css';
import { token } from '@atlaskit/tokens';

const layout = cssMap({
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 26rem), 1fr))',
    gap: token('space.300'),
  },
});
export function OnboardingColumns({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <Box xcss={layout.grid} aria-busy={busy}>
      {children}
    </Box>
  );
}
