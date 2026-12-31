import { useOnboardingMotion } from './useOnboardingMotion';
import { Box } from '@atlaskit/primitives/compiled/box';
import ArrowRightIcon from '@atlaskit/icon/core/arrow-right';
import CheckCircleIcon from '@atlaskit/icon/core/check-circle';
import { Inline } from '@atlaskit/primitives/compiled/inline';
import { Stack } from '@atlaskit/primitives/compiled/stack';
import { Text } from '@atlaskit/primitives/compiled/text';
import ProgressBar from '@atlaskit/progress-bar';
import { token } from '@atlaskit/tokens';

function resolveIcon<T>(icon: T): T {
  const candidate = icon as unknown;
  if (typeof candidate === 'function') return icon;
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as { default?: unknown }).default === 'function'
  ) {
    return (candidate as { default: T }).default;
  }
  return icon;
}

const Next = resolveIcon(ArrowRightIcon);
const Done = resolveIcon(CheckCircleIcon);

type Props = {
  labels: readonly [string, string, string] | readonly [string, string, string, string];
  current: 2 | 3 | 4;
  caption: string;
  // Optional completion evidence for each task after the connected host.
  completed?: readonly boolean[];
  doneLabel?: string;
};

// Keep each arrow with its destination when Forge narrows the available space.
export function OnboardingProgress({ labels, current, caption, completed, doneLabel }: Props) {
  const progress = completed?.length
    ? completed.filter(Boolean).length / completed.length
    : current / labels.length;
  const reveal = useOnboardingMotion(caption);
  return (
    <Box data-onboarding-progress="" role="group" aria-label={caption}>
      <Stack space="space.100">
        <Box ref={reveal}>
          <Text weight="medium">{caption}</Text>
        </Box>
        <ProgressBar value={progress} ariaLabel={caption} />
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {labels.map((label, index) => (
            <Box
              key={label}
              data-onboarding-step={index + 1}
              aria-current={current === index + 1 && !completed?.[index - 1] ? 'step' : undefined}
            >
              <Inline space="space.075" alignBlock="center">
                {index === 0 ? (
                  <Done label="" color={token('color.icon.success')} />
                ) : (
                  <Next label="" color={token('color.icon.subtle')} />
                )}
                {completed?.[index - 1] ? (
                  <Done label={doneLabel ?? ''} color={token('color.icon.success')} />
                ) : null}
                <Text
                  color={
                    index === 0 || completed?.[index - 1] ? 'color.text.success' : 'color.text'
                  }
                  weight={current === index + 1 ? 'medium' : 'regular'}
                >
                  {label}
                </Text>
              </Inline>
            </Box>
          ))}
        </Inline>
      </Stack>
    </Box>
  );
}
