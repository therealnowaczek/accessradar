import { useOnboardingMotion } from './useOnboardingMotion';
import type { ReactNode } from 'react';
import { cssMap } from '@atlaskit/css';
import Heading from '@atlaskit/heading';
import { Box } from '@atlaskit/primitives/compiled/box';
import { Inline } from '@atlaskit/primitives/compiled/inline';
import { Stack } from '@atlaskit/primitives/compiled/stack';
import { Text } from '@atlaskit/primitives/compiled/text';
import { token } from '@atlaskit/tokens';

const styles = cssMap({
  frame: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: '0',
    backgroundColor: token('elevation.surface.sunken'),
    borderRadius: token('radius.large'),
    paddingBlockEnd: token('space.150'),
    paddingInline: token('space.150'),
  },
  bar: { paddingBlock: token('space.150'), paddingInline: token('space.050') },
  dot: {
    padding: token('space.050'),
    borderRadius: token('radius.full'),
    backgroundColor: token('color.background.neutral.bold'),
  },
  content: {
    flexGrow: 1,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    minWidth: '0',
    backgroundColor: token('elevation.surface'),
    borderRadius: token('radius.medium'),
    padding: token('space.200'),
  },
});

// Keep the window mounted as the data source changes. The host supplies localized labels.
export function OnboardingPreview({
  source,
  label,
  title,
  children,
}: {
  source: 'example' | 'user';
  label: string;
  title: string;
  children: ReactNode;
}) {
  const reveal = useOnboardingMotion(source);
  return (
    <Box as="section" aria-label={label} data-onboarding-preview={source} xcss={styles.frame}>
      <Box xcss={styles.bar} role="status">
        <Inline alignBlock="center" space="space.150">
          <Box aria-hidden="true">
            <Inline space="space.050">
              <Box xcss={styles.dot} />
              <Box xcss={styles.dot} />
              <Box xcss={styles.dot} />
            </Inline>
          </Box>
          <Text weight="medium" color="color.text.subtle">
            {label}
          </Text>
        </Inline>
      </Box>
      <Box ref={reveal} xcss={styles.content}>
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {title}
          </Heading>
          {children}
        </Stack>
      </Box>
    </Box>
  );
}
