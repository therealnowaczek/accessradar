import { progressButtonProps } from './progressButtonProps';
import IconButton from '@atlaskit/button/icon/button';
import Button from '@atlaskit/button/default/button';
import Spinner from '@atlaskit/spinner';
import { Box } from '@atlaskit/primitives/compiled/box';
import { cssMap } from '@atlaskit/css';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { t } from './i18n';

const styles = cssMap({
  fieldValue: {
    display: 'block',
    textAlign: 'start',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  content: { display: 'inline-grid', alignItems: 'center', justifyItems: 'center' },
  label: { gridArea: '1 / 1', visibility: 'hidden' },
  spinner: { gridArea: '1 / 1', display: 'inline-flex' },
});

type Props = Omit<ComponentPropsWithoutRef<typeof Button>, 'children' | 'isLoading'> & {
  children: React.ReactNode;
  busy?: boolean;
};

// The built-in loading state appends an English suffix to the accessible name.
export const ProgressButton = forwardRef<React.ElementRef<'button'>, Props>(function ProgressButton(
  { children, busy, ...props },
  ref,
) {
  const name = props['aria-label'] || (typeof children === 'string' ? children : undefined);
  return (
    <Button
      {...props}
      ref={ref}
      {...progressButtonProps(
        props,
        busy,
        name ? t('action.inProgress', { action: name }) : t('ui.loading'),
      )}
    >
      {busy ? (
        <Box as="span" xcss={styles.content}>
          <Box as="span" xcss={styles.label}>
            {children}
          </Box>
          <Box as="span" aria-hidden="true" xcss={styles.spinner}>
            <Spinner
              label={t('ui.loading')}
              size="small"
              appearance={
                props.appearance === 'primary' || props.appearance === 'danger'
                  ? 'invert'
                  : 'inherit'
              }
            />
          </Box>
        </Box>
      ) : props.shouldFitContainer && props.iconAfter ? (
        <Box as="span" xcss={styles.fieldValue}>
          {children}
        </Box>
      ) : (
        children
      )}
    </Button>
  );
});

type IconProps = Omit<ComponentPropsWithoutRef<typeof IconButton>, 'isLoading' | 'label'> & {
  busy?: boolean;
  label: string;
};

function RefreshSpinner() {
  return (
    <Box as="span" aria-hidden="true" xcss={styles.spinner}>
      <Spinner label={t('ui.loading')} size="small" />
    </Box>
  );
}

export function ProgressIconButton({ busy, label, icon, onClick, ...props }: IconProps) {
  return (
    <IconButton
      {...props}
      icon={busy ? RefreshSpinner : icon}
      label={busy ? t('action.inProgress', { action: label }) : label}
      isDisabled={!busy && props.isDisabled}
      aria-disabled={busy || props['aria-disabled']}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    />
  );
}
