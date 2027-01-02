import type { ReactNode } from 'react';
import { Text } from '@atlaskit/primitives/compiled/text';

// Account for the row and trigger hover surfaces together.
export function EntityLabel({
  children,
  selected,
  disabled,
}: {
  children: ReactNode;
  selected: boolean;
  disabled?: boolean;
}) {
  return (
    <Text
      color={
        disabled ? 'color.text.disabled' : selected ? 'color.text' : 'color.text.accent.blue.bolder'
      }
      weight="medium"
    >
      {children}
    </Text>
  );
}
