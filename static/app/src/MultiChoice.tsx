import { Box } from '@atlaskit/primitives/compiled/box';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import Textfield from '@atlaskit/textfield';
import Checkbox from '@atlaskit/checkbox';
import Button from '@atlaskit/button/default/button';
import CrossIcon from '@atlaskit/icon/core/cross';
import { useState, type FocusEvent } from 'react';
import { t } from './i18n';
type Choice = { label: string; value: string };
export function MultiChoice({
  label,
  descriptionId,
  onBlur,
  loading = false,
  max = Infinity,
  inputId,
  invalid,
  options,
  selected,
  onChange,
}: {
  label: string;
  descriptionId?: string;
  onBlur?: () => void;
  loading?: boolean;
  max?: number;
  inputId: string;
  invalid: boolean;
  options: Choice[];
  selected: readonly Choice[];
  onChange: (items: Choice[]) => void;
}) {
  const [query, setQuery] = useState('');
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const term = normalize(query.trim());
  const matches = loading ? [] : options.filter((item) => normalize(item.label).includes(term));
  const ids = new Set(selected.map((item) => item.value));
  const remove = (item: Choice) => onChange(selected.filter((other) => other.value !== item.value));
  return (
    <Box
      onBlur={(event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.();
      }}
    >
      <Stack space="space.100">
        <Text size="small" color="color.text.subtle">
          {t('ui.options.search')}
        </Text>
        <Textfield
          isCompact
          id={inputId}
          aria-describedby={descriptionId}
          aria-required
          aria-busy={loading}
          aria-label={label + ' · ' + t('ui.options.search')}
          isInvalid={invalid}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              const item = matches[0];
              if (matches.length === 1 && item && !ids.has(item.value) && ids.size < max) {
                onChange([...selected, item]);
                setQuery('');
              }
            }
          }}
        />
        <Box role="status">
          <Text size="small">
            {t('queue.pendingCount', { selected: selected.length })} ·{' '}
            {loading
              ? t('ui.loading')
              : matches.length
                ? t('ui.options.count', { count: matches.length })
                : t('ui.options.none')}
          </Text>
        </Box>
        <Box data-ar-picker-list="" role="group" aria-label={label}>
          {matches.map((item) => (
            <Checkbox
              key={item.value}
              label={item.label}
              isChecked={ids.has(item.value)}
              isDisabled={!ids.has(item.value) && ids.size >= max}
              onChange={() => (ids.has(item.value) ? remove(item) : onChange([...selected, item]))}
            />
          ))}
        </Box>
        {selected.length > 0 && (
          <Box data-ar-picker-list="">
            <Inline shouldWrap space="space.050">
              <Button
                appearance="subtle"
                spacing="compact"
                onClick={() => {
                  onChange([]);
                  setQuery('');
                  document.getElementById(inputId)?.focus();
                }}
              >
                {t('ui.options.clear')}
              </Button>
              {selected.map((item) => (
                <Box key={item.value} data-ar-choice="">
                  <Button
                    spacing="compact"
                    iconAfter={CrossIcon}
                    aria-label={t('ui.options.remove', { value: item.label })}
                    onClick={() => {
                      remove(item);
                      document.getElementById(inputId)?.focus();
                    }}
                  >
                    <Box as="span" data-ar-option="">
                      {item.label}
                    </Box>
                  </Button>
                </Box>
              ))}
            </Inline>
          </Box>
        )}
      </Stack>
    </Box>
  );
}
