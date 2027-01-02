import { ProgressButton } from './ProgressButton';
import Modal, {
  ModalHeader,
  ModalTitle,
  ModalBody,
  ModalFooter,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import { Label } from '@atlaskit/form';
import { useEffect, useRef, useState, type ElementRef } from 'react';
import Button from '@atlaskit/button/default/button';
import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
import { RadioGroup } from '@atlaskit/radio';
import { Stack, Inline, Text } from '@atlaskit/primitives';
import { Box } from '@atlaskit/primitives/compiled/box';
import Textfield from '@atlaskit/textfield';
import { t } from './i18n';

type Choice = { label: string; value: string | number };
export function OptionPicker<T extends Choice>({
  inputId,
  'aria-label': label,
  'aria-describedby': describedBy,
  selectedLabel,
  placeholder,
  spacing,
  noOptionsMessage,
  isClearable,
  isInvalid,
  options,
  value,
  onChange,
  isDisabled = false,
  isLoading = false,
}: {
  inputId: string;
  'aria-label': string;
  'aria-describedby'?: string;
  selectedLabel?: (item: T) => string;
  placeholder?: string;
  spacing?: 'compact' | 'default';
  noOptionsMessage?: () => string;
  isClearable?: boolean;
  isInvalid?: boolean;
  options: T[];
  value?: T | null;
  onChange: (item: T | null) => void;
  isDisabled?: boolean;
  isLoading?: boolean;
}) {
  const anchorRef = useRef<ElementRef<'button'>>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const clearRef = useRef<ElementRef<'button'>>(null);
  const cancelRef = useRef<ElementRef<'button'>>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Choice['value']>();
  const active = open && !isDisabled && !isLoading;
  const close = () => setOpen(false);
  useEffect(() => {
    if (!active || !panel) return;
    // The dialog's tab cycle treats every Atlaskit radio as a separate stop.
    const handleKeys = (event: KeyboardEvent) => {
      if (
        event.key === 'Tab' &&
        event.target instanceof HTMLInputElement &&
        event.target.type === 'radio'
      ) {
        const target = event.shiftKey ? searchRef.current : (clearRef.current ?? cancelRef.current);
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          target.focus();
        }
        return;
      }
    };
    panel.addEventListener('keydown', handleKeys, true);
    return () => panel.removeEventListener('keydown', handleKeys, true);
  }, [active, panel]);
  const show = () => {
    if (isDisabled || isLoading) return;
    setDraft(value?.value);
    setQuery('');
    setOpen(true);
  };
  const title =
    (value && selectedLabel ? selectedLabel(value) : value?.label) ||
    placeholder ||
    t('ui.options.choose');
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const term = normalize(query.trim());
  const matches = active ? options.filter((item) => normalize(item.label).includes(term)) : [];
  const chosen = matches.find((item) => item.value === draft);
  const panelId = inputId + '-picker';
  return (
    <Box>
      <ProgressButton
        id={inputId}
        spacing={spacing}
        ref={anchorRef}
        isDisabled={isDisabled}
        busy={isLoading}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        shouldFitContainer
        iconAfter={ChevronDownIcon}
        aria-label={label + ' · ' + title}
        aria-expanded={active}
        aria-haspopup="dialog"
        onClick={() => (active ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            show();
          }
        }}
      >
        {title}
      </ProgressButton>
      <ModalTransition>
        {active && (
          <Modal width="small" autoFocus={searchRef} onClose={close}>
            <ModalHeader hasCloseButton closeButtonLabel={t('adminNav.close')}>
              <ModalTitle isMultiline>
                <Box as="span" id={panelId + '-label'}>
                  {label}
                </Box>
              </ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Box ref={setPanel}>
                <Stack space="space.100">
                  <Label htmlFor={panelId + '-search'}>{t('ui.options.search')}</Label>
                  <Textfield
                    isCompact
                    ref={searchRef}
                    id={panelId + '-search'}

                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === 'ArrowDown') {
                        if (event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        const next = matches[0];
                        if (event.key === 'Enter' && matches.length === 1 && next) {
                          close();
                          if (next.value !== value?.value) onChange(next);
                        } else
                          (
                            panel?.querySelector<HTMLInputElement>('input:checked') ??
                            panel?.querySelector<HTMLInputElement>('input[type="radio"]')
                          )?.focus();
                      }
                    }}
                  />
                  <Box role="status">
                    <Text size="small">
                      {matches.length
                        ? t('ui.options.count', { count: matches.length })
                        : !term && noOptionsMessage
                          ? noOptionsMessage()
                          : t('ui.options.none')}
                    </Text>
                  </Box>
                  <Box data-ar-picker-list="">
                    <RadioGroup
                      labelId={panelId + '-label'}
                      name={panelId}
                      options={matches.map((item) => ({
                        name: panelId,
                        label: item.label,
                        value: 'item-' + item.value,
                      }))}
                      value={chosen ? 'item-' + chosen.value : 'none'}
                      onChange={(event) => {
                        const key = event.currentTarget.value;
                        setDraft(matches.find((item) => 'item-' + item.value === key)?.value);
                      }}
                    />
                  </Box>
                </Stack>
              </Box>
            </ModalBody>
            <ModalFooter>
              <Inline space="space.050" alignInline="end" shouldWrap>
                {isClearable && value && (
                  <Button
                    ref={clearRef}
                    appearance="subtle"
                    onClick={() => {
                      close();
                      onChange(null);
                    }}
                  >
                    {t('ui.options.clear')}
                  </Button>
                )}
                <Button ref={cancelRef} appearance="subtle" onClick={close}>
                  {t('confirm.cancel')}
                </Button>
                <Button
                  appearance="primary"
                  isDisabled={!chosen}
                  onClick={() => {
                    if (chosen) {
                      close();
                      if (chosen.value !== value?.value) onChange(chosen);
                    }
                  }}
                >
                  {t('ui.options.apply')}
                </Button>
              </Inline>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Box>
  );
}
