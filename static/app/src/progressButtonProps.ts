import type Button from '@atlaskit/button/default/button';
import type { ComponentPropsWithoutRef } from 'react';

type ButtonProps = ComponentPropsWithoutRef<typeof Button>;
type Interaction = Pick<
  ButtonProps,
  'aria-disabled' | 'aria-label' | 'aria-live' | 'isDisabled' | 'onClick' | 'onKeyDown'
>;

// Apply last on the ADS button. Keep the focused control mounted during a request.
// The caller supplies the localized accessible name and owns the in-flight write guard.
export function progressButtonProps(
  props: Interaction,
  busy: boolean | undefined,
  busyLabel: string,
): Interaction {
  return {
    'aria-live': 'polite',
    'aria-label': busy ? busyLabel : props['aria-label'],
    'aria-disabled': busy || props['aria-disabled'],
    isDisabled: !busy && props.isDisabled,
    onKeyDown: busy ? undefined : props.onKeyDown,
    onClick: busy ? (event) => event.preventDefault() : props.onClick,
  };
}
