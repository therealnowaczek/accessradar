import { useLayoutEffect, useRef, useState } from 'react';
import IconButton from '@atlaskit/button/icon/button';
import ChevronLeftIcon from '@atlaskit/icon/core/chevron-left';
import ChevronRightIcon from '@atlaskit/icon/core/chevron-right';
import { Box, Inline, Text } from '@atlaskit/primitives';
import { useCall } from './data';
import { t } from './i18n';

// Both resolvers return at most fifty records and a separate total for the current status.
const size = 50;

/** Request only the page the user is looking at. If its final alert disappears, go back. */
export function useResultPages<T>(
  resolver: 'listAlerts' | 'listExceptions' | null,
  initial: string,
  pending = false,
) {
  const [{ status, page }, setView] = useState({ status: initial, page: 1 });
  const list = useCall<{ items: T[]; total: number }>(resolver, { status, page });
  const region = useRef<HTMLDivElement>(null);
  const position = useRef<number | null>(null);
  const total = list.data?.total ?? 0;
  const last = Math.max(1, Math.ceil(total / size));
  const missing = !!list.data && !list.data.items.length && page > last;
  const from = (page - 1) * size + 1;
  const to = from + (list.data?.items.length ?? 0) - 1;
  const change = (next: number) => {
    position.current = 0;
    setView({ status, page: next });
  };
  useLayoutEffect(() => {
    if (!list.data || list.loading || list.error || pending) return;
    if (missing) {
      position.current = size - 1;
      setView({ status, page: last });
      return;
    }
    if (position.current === null) return;
    const index = position.current;
    const frame = window.requestAnimationFrame(() => {
      // Do not steal focus if the user has already opened a filter during the read.
      if (
        document.activeElement !== document.body &&
        document.activeElement &&
        region.current?.contains(document.activeElement)
      ) {
        position.current = null;
        return;
      }
      const targets = region.current?.querySelectorAll<HTMLElement>(
        '[data-ar-record] button:not(:disabled)',
      );
      const target =
        targets?.[Math.min(index, targets.length - 1)] ??
        region.current?.querySelector<HTMLElement>('[data-ar-reset] button, [role=combobox]');
      if (target) {
        position.current = null;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [list.data, list.loading, list.error, last, missing, status, pending]);
  const pager = (busy = false) =>
    total > size ? (
      <Box as="nav" aria-label={t('table.pager.label')}>
        <Inline space="space.100" alignBlock="center" alignInline="end" shouldWrap>
          <span role="status">
            <Text color="color.text.subtle">{t('table.page.range', { from, to, total })}</Text>
          </span>
          <IconButton
            label={t('table.page.previous')}
            icon={ChevronLeftIcon}
            isDisabled={busy || list.loading || page <= 1}
            onClick={() => change(page - 1)}
          />
          <IconButton
            label={t('table.page.next')}
            icon={ChevronRightIcon}
            isDisabled={busy || list.loading || page >= last}
            onClick={() => change(page + 1)}
          />
        </Inline>
      </Box>
    ) : null;
  return {
    list: { ...list, data: missing ? undefined : list.data },
    status,
    region,
    pager,
    setStatus: (next: string) => {
      if (status !== next) {
        position.current = null;
        setView({ status: next, page: 1 });
      }
    },
    focusAfterRead: (index: number) => {
      position.current = index;
    },
  };
}
