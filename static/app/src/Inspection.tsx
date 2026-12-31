import { useState, useRef, type ReactNode } from 'react';
import { EntityDetailsPanel } from './EntityDetailsPanel';
import type { DrawerLevel } from './Drawer';
import { ActionScope } from './Toast';
import { t } from './i18n';
import { Text } from '@atlaskit/primitives';

export function useInspection() {
  const [level, setLevel] = useState<DrawerLevel>();
  const [keys, setKeys] = useState<string[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const dismiss = () => setLevel(undefined);
  const table = {
    inspected: level?.key,
    onPageChange: dismiss,
    onOrderChange: (order: string[]) =>
      setKeys((previous) =>
        previous.length === order.length && previous.every((key, index) => key === order[index])
          ? previous
          : order,
      ),
  };
  function render(children: ReactNode, open: (key: string) => void) {
    const index = level ? keys.indexOf(level.key) : -1;
    const close = () => {
      dismiss();
      requestAnimationFrame(() => {
        if (!level || !list.current || document.activeElement !== document.body) return;
        const trigger = Array.from(
          list.current.querySelectorAll<HTMLElement>('[data-ar-entity]'),
        ).find((el) => el.dataset.arEntity === level.key);
        (trigger ?? list.current).focus();
      });
    };
    return (
      <div className="finding-split">
        <div tabIndex={-1} ref={list}>
          {children}
        </div>
        {level && (
          <EntityDetailsPanel
            title={level.title}
            recordKey={level.key}
            current={level.description ?? ''}
            previousLabel={t('inspection.previous')}
            nextLabel={t('inspection.next')}
            closeLabel={t('adminNav.close')}
            previous={index > 0 ? () => open(keys[index - 1]) : undefined}
            next={index >= 0 && index + 1 < keys.length ? () => open(keys[index + 1]) : undefined}
            close={close}
          >
            {level.description && <Text color="color.text.subtle">{level.description}</Text>}
            <ActionScope key={level.key}>{level.content}</ActionScope>
          </EntityDetailsPanel>
        )}
      </div>
    );
  }
  return { render, table, show: setLevel, dismiss, current: level?.key };
}
