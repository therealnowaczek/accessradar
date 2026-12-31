import { ProgressButton } from './ProgressButton';
import { Box } from '@atlaskit/primitives/compiled/box';
import { t } from './i18n';
import { useEffect, useRef, useState, type ElementRef } from 'react';
import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
import { DropdownItemRadio, DropdownItemRadioGroup } from '@atlaskit/dropdown-menu';
import { Popover } from '@atlaskit/top-layer/popover/popover';
import { PopoverSurface } from '@atlaskit/top-layer/popover-surface';
import { useAnchoredPopover } from '@atlaskit/top-layer/use-anchored-popover';
import { useArrowNavigation } from '@atlaskit/top-layer/use-arrow-navigation/use-arrow-navigation';
import VisuallyHidden from '@atlaskit/visually-hidden';

export function SectionChoice<T extends string>({
  id,
  label,
  disabled = false,
  loading = false,
  options,
  value,
  onChange,
}: {
  disabled?: boolean;
  loading?: boolean;
  id: string;
  label: string;
  options: { label: string; value: T }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const trigger = useRef<ElementRef<'button'>>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [announced, setAnnounced] = useState<T | null>(null);
  const locked = disabled || loading;
  useEffect(() => {
    if (locked) setOpen(false);
  }, [locked]);
  const selected = options.find((item) => item.value === value);
  const menuId = id + '-choices';
  const show = () => {
    if (locked) return;
    setAnnounced(null);
    setOpen(true);
  };
  const close = () => setOpen(false);
  useAnchoredPopover({
    anchorRef: trigger,
    popoverRef: panel,
    placement: { axis: 'block', edge: 'end', align: 'start' },
    inlineSize: 'min-anchor',
    isOpen: open,
  });
  useArrowNavigation({ containerRef: panel, isEnabled: open, onClose: close });
  return (
    <Box>
      <ProgressButton
        id={id}
        ref={trigger}
        isDisabled={disabled}
        busy={loading}
        shouldFitContainer
        iconAfter={ChevronDownIcon}
        aria-label={label + ' · ' + (selected?.label ?? '')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show();
          }
        }}
        onClick={() => (open ? close() : show())}
      >
        {selected?.label}
      </ProgressButton>
      <Popover ref={panel} id={menuId} role="menu" label={label} isOpen={open} onClose={close}>
        <PopoverSurface>
          <DropdownItemRadioGroup id={id + '-group'}>
            {options.map((option) => (
              <DropdownItemRadio
                isDisabled={locked}
                key={option.value}
                id={id + '-' + option.value}
                isSelected={value === option.value}
                onClick={() => {
                  close();
                  if (!locked && option.value !== value) {
                    onChange(option.value);
                    setAnnounced(option.value);
                  }
                }}
              >
                {option.label}
              </DropdownItemRadio>
            ))}
          </DropdownItemRadioGroup>
        </PopoverSurface>
      </Popover>
      <VisuallyHidden>
        <Box as="span" role="status">
          {selected && announced === value ? t('ui.options.added', { value: selected.label }) : ''}
        </Box>
      </VisuallyHidden>
    </Box>
  );
}
