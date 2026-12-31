import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { Box } from '@atlaskit/primitives/compiled/box';
import DatePicker from '@atlaskit/datetime-picker/date-picker';
import { t } from './i18n';

// Require localized controls at every call site. Keep legacy ADS options out of the adapter.
type PickerProps = ComponentProps<typeof DatePicker>;
type LocalizedPickerProps = Omit<
  PickerProps,
  'appearance' | 'defaultIsOpen' | 'hideIcon' | 'icon' | 'innerProps'
> &
  Required<
    Pick<
      PickerProps,
      | 'label'
      | 'locale'
      | 'placeholder'
      | 'calendarLabel'
      | 'openCalendarLabel'
      | 'previousMonthLabel'
      | 'nextMonthLabel'
      | 'clearControlLabel'
      | 'onChange'
    >
  >;

// DatePicker exposes month labels only. Remove this adapter once it forwards year labels.
export default function LocalizedDatePicker(props: LocalizedPickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const previous = t('ui.calendar.previousYear');
  const next = t('ui.calendar.nextYear');
  // DatePicker and its nested Select each add a value ID, but only one
  // is mounted. Preserve the caller's help IDs even during a field update.
  useLayoutEffect(() => {
    const field = root.current;
    if (!field) return;
    const external = new Set(props['aria-describedby']?.split(/\s+/));
    const syncDescription = () => {
      const input = field.querySelector('input[role="combobox"]');
      const ids = input?.getAttribute('aria-describedby');
      if (!input || !ids) return;
      const valid = ids
        .split(/\s+/)
        .filter((id) => external.has(id) || document.getElementById(id))
        .join(' ');
      if (valid === ids) return;
      if (valid) input.setAttribute('aria-describedby', valid);
      else input.removeAttribute('aria-describedby');
    };
    syncDescription();
    const observer = new window.MutationObserver(syncDescription);
    observer.observe(field, {
      childList: true,
      subtree: true,
      attributeFilter: ['aria-describedby'],
    });
    return () => observer.disconnect();
  }, [props['aria-describedby']]);
  useLayoutEffect(() => {
    const field = root.current;
    if (!field) return;
    const clearButton = (target: EventTarget | null) => {
      const button = target instanceof window.Element ? target.closest('button') : null;
      return props.clearControlLabel &&
        button?.getAttribute('aria-label') === props.clearControlLabel
        ? button
        : null;
    };
    // Keep the select from treating header or clear activation as date selection.
    const retainButtonActivation = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target;
      if (
        clearButton(target) ||
        (target instanceof window.Element &&
          target.closest('[role="group"] button') &&
          !target.closest('[role="grid"]'))
      ) {
        event.stopPropagation();
      }
    };
    // Select clears on pointer down only. Route non-pointer clicks through
    // the same handler so it also restores input focus and closes the popup.
    const activateClear = (event: MouseEvent) => {
      if (event.detail !== 0) return;
      const button = clearButton(event.target);
      if (!button || button.disabled) return;
      event.stopPropagation();
      button.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    };
    field.addEventListener('keydown', retainButtonActivation);
    field.addEventListener('click', activateClear);
    return () => {
      field.removeEventListener('keydown', retainButtonActivation);
      field.removeEventListener('click', activateClear);
    };
  }, [props.clearControlLabel]);
  useLayoutEffect(() => {
    const field = root.current;
    if (!field || (previous === 'Previous year' && next === 'Next year')) return;
    const update = () => {
      field.querySelectorAll('[role="group"] button').forEach((button) => {
        const name = button.textContent ?? '';
        const match = /^(Previous year|Next year)(, .+)$/.exec(name);
        if (match)
          button.setAttribute(
            'aria-label',
            (match[1] === 'Previous year' ? previous : next) + match[2],
          );
      });
    };
    update();
    const observer = new window.MutationObserver(update);
    observer.observe(field, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [previous, next]);
  return (
    <Box ref={root}>
      <DatePicker {...props} shouldShowCalendarButton placeholder={props.placeholder} />
    </Box>
  );
}
