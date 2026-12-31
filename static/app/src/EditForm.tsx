import { ProgressButton } from './ProgressButton';
import { ErrorMessage, RequiredAsterisk } from '@atlaskit/form';
import Textfield from '@atlaskit/textfield';
import { focusInvalidField, FormField } from './ui';
import { Box } from '@atlaskit/primitives/compiled/box';
import { useState, useRef, useEffect, type ReactNode } from 'react';
import { Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import { errorText } from './api';
import { DrawerBody, DrawerFooter, usePanelDraft } from './Drawer';
import { t } from './i18n';

/** Share the save, recovery and dirty-navigation behaviour across settings panels. */
export function EditForm({
  children,
  onSave,
  onCancel,
  dirty,
  create = false,
  pending = false,
  label,
  invalid,
  onInvalid,
}: {
  create?: boolean;
  pending?: boolean;
  label?: string;
  invalid?: boolean;
  onInvalid?: () => void;
  children: ReactNode;
  onSave: () => Promise<void>;
  onCancel: () => void;
  /** Save stays disabled until something changed (R-9.3). */
  dirty: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLDivElement | null>(null);
  const saving = useRef(false);
  useEffect(() => {
    if (!busy) return;
    const id = window.setTimeout(() => setSlow(true), 500);
    return () => window.clearTimeout(id);
  }, [busy]);
  const submit = async () => {
    if (saving.current || pending || (!dirty && !create)) return;
    const firstInvalid = () =>
      form.current?.querySelector<HTMLElement>(
        'input[aria-invalid=true],input:invalid,[aria-invalid=true] input,[data-field-invalid=true] input',
      );
    if (invalid || firstInvalid()) {
      onInvalid?.();
      if (onInvalid) requestAnimationFrame(() => focusInvalidField(firstInvalid()));
      else focusInvalidField(firstInvalid());
      return;
    }
    saving.current = true;
    setError('');
    setBusy(true);
    setSlow(false);
    try {
      await onSave();
    } catch (error) {
      const reason = errorText(error);
      setError(reason === t('api.somethingWentWrong') ? t('errors.save') : reason);
    } finally {
      setBusy(false);
      setSlow(false);
      saving.current = false;
    }
  };
  const cancel = usePanelDraft(
    { dirty, busy, save: invalid || pending || create ? undefined : submit },
    onCancel,
  );
  const feedback = (
    <>
      {busy && slow ? (
        <Box role="status">
          <Text color="color.text.subtle">{t('settings.saving')}</Text>
        </Box>
      ) : null}
      {error ? (
        <Box role="alert">
          <SectionMessage appearance="error" iconLabel={t('message.error')}>
            <Text as="p">{error}</Text>
          </SectionMessage>
        </Box>
      ) : null}
    </>
  );
  return (
    <>
      <DrawerBody>
        <Box
          ref={(node: HTMLDivElement | null) => {
            form.current = node;
            if (node) node.inert = busy;
          }}
          aria-busy={busy}
          onChangeCapture={() => setError('')}
          onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
            if (
              event.key === 'Enter' &&
              event.target instanceof HTMLInputElement &&
              event.target.type === 'number' &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              void submit();
            }
          }}
        >
          <Stack space="space.150">{children}</Stack>
        </Box>
      </DrawerBody>
      <DrawerFooter onCancel={cancel} disabled={busy} feedback={feedback}>
        <ProgressButton
          appearance="primary"
          busy={busy}
          isDisabled={(!dirty && !create) || busy || pending}
          onClick={() => void submit()}
        >
          {label ?? t('settings.save')}
        </ProgressButton>
      </DrawerFooter>
    </>
  );
}

export function ValidatedField({
  label,
  value,
  onChange,
  error,
  attempted,
  helper,
  required = false,
  number = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  attempted: boolean;
  helper?: string;
  required?: boolean;
  number?: boolean;
}) {
  const [visited, setVisited] = useState(false);
  const [focused, setFocused] = useState(false);
  const message = (attempted || visited) && error;
  return (
    <FormField
      label={
        <>
          {label}
          {required && <RequiredAsterisk />}
        </>
      }
      helper={message ? undefined : helper}
    >
      {(id, helperId) => (
        <>
          <Textfield
            isCompact
            id={id}
            type={number ? 'number' : 'text'}
            value={value}
            onChange={(event) => onChange(event.currentTarget.value)}
            aria-invalid={Boolean(message)}
            aria-required={required}
            isInvalid={Boolean(message)}
            aria-describedby={message ? id + '-error' : helper ? helperId : undefined}
            onBlur={() => {
              setVisited(true);
              setFocused(false);
            }}
            onFocus={() => setFocused(true)}
          />
          <Box
            id={id + '-error'}
            aria-live="polite"
            aria-atomic={focused ? undefined : false}
            aria-relevant={focused ? undefined : 'all'}
          >
            {message ? <ErrorMessage iconLabel={t('message.error')}>{error}</ErrorMessage> : null}
          </Box>
        </>
      )}
    </FormField>
  );
}
