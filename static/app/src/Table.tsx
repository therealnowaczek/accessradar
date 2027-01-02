import { usePagerFocus } from './usePagerFocus';
import { OptionPicker } from './OptionPicker';
import { useLayoutEffect, useRef, useState } from 'react';
import IconButton from '@atlaskit/button/icon/button';
import ChevronLeftIcon from '@atlaskit/icon/core/chevron-left';
import ChevronRightIcon from '@atlaskit/icon/core/chevron-right';
import { cssMap } from '@atlaskit/css';
import {
  DynamicTableStateless as DynamicTable,
  type DynamicTableProps,
} from '@atlaskit/dynamic-table';
import { Box } from '@atlaskit/primitives/compiled/box';
import { Stack } from '@atlaskit/primitives/compiled/stack';
import { Inline, Text } from '@atlaskit/primitives';
import { token } from '@atlaskit/tokens';
import { t } from './i18n';
import { FormField } from './ui';
import type { ReactNode } from 'react';

type Order = 'ASC' | 'DESC';
const styles = cssMap({
  item: {
    paddingBlock: token('space.150'),
    paddingInline: token('space.050'),
    minWidth: '0',
    borderBlockEndWidth: token('border.width'),
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: token('color.border'),
    overflowWrap: 'anywhere',
  },
  value: { minWidth: '0', maxWidth: '100%', overflowWrap: 'anywhere' },
});

/** Sort the full set before taking a page. ADS uses each cell's key, including numeric keys. */
function sortedPage(
  rows: NonNullable<DynamicTableProps['rows']>,
  column: number,
  order: Order,
  start: number,
  count: number,
) {
  if (column < 0) return rows.slice(start, start + count);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent' });
  return [...rows]
    .sort((a, b) => {
      const x = a.cells[column]?.key,
        y = b.cells[column]?.key;
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      if (typeof x !== typeof y) return typeof x === 'number' ? -1 : 1;
      return (
        (order === 'ASC' ? 1 : -1) *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : collator.compare(String(x), String(y)))
      );
    })
    .slice(start, start + count);
}

/**
 * Use the available content width, including inside a side panel. Switching
 * presentation keeps the same actions, sort key, order and current page.
 */
export default function Table({
  head,
  rows,
  rowsPerPage,
  defaultSortKey,
  defaultSortOrder,
  defaultPage,
  beforeRows,
  inspected,
  onOrderChange,
  onPageChange,
  ...props
}: DynamicTableProps & {
  inspected?: string;
  onOrderChange?: (keys: string[]) => void;
  onPageChange?: () => void;
  beforeRows?: (visibleKeys: string[]) => ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const measuredMinimum = useRef(0);
  const [compact, setCompact] = useState(false);
  const [order, setOrder] = useState<Order>(defaultSortOrder || 'ASC');
  const [sortKey, setSortKey] = useState(defaultSortKey);
  const [page, setPage] = useState(defaultPage ?? 1);
  const resizeFocus = useRef<string | undefined>(undefined);
  const focusPage = useRef(false);
  const columns = head?.cells ?? [];
  const minWidth = Math.max(640, columns.length * 112);
  const total = rows?.length ?? 0;
  const size = rowsPerPage || total || 1;
  const ordered = onOrderChange
    ? sortedPage(
        rows ?? [],
        columns.findIndex((c) => sortKey !== undefined && c.key === sortKey),
        order,
        0,
        total,
      ).map((row) => String(row.key))
    : [];
  const active = inspected === undefined ? -1 : ordered.indexOf(inspected);
  const activePage = active < 0 ? undefined : Math.floor(active / size) + 1;
  useLayoutEffect(() => {
    onOrderChange?.(ordered);
    if (activePage !== undefined && activePage !== page) setPage(activePage);
  });
  useLayoutEffect(() => {
    const key = resizeFocus.current;
    resizeFocus.current = undefined;
    if (!key || !panel.current || document.activeElement !== document.body || !document.hasFocus())
      return;
    const triggers = panel.current.querySelectorAll<HTMLElement>('[data-ar-entity]');
    Array.from(triggers)
      .find((trigger) => trigger.dataset.arEntity === key)
      ?.focus();
  }, [compact]);
  const current = activePage ?? Math.max(1, Math.min(page, Math.ceil(total / size)));
  const rememberPage = usePagerFocus(current);
  const offset = (current - 1) * size;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const table = compact ? null : el.querySelector('table');
    const update = () => {
      const width = el.clientWidth;
      if (!width) return;
      // Keep the measured threshold while the grid is unmounted. Otherwise
      // the narrower list immediately switches back to the overflowing grid.
      if (table && el.contains(table)) {
        measuredMinimum.current = el.scrollWidth > width + 1 ? el.scrollWidth : 0;
      }
      const next = width < Math.max(minWidth, measuredMinimum.current);
      const focused = document.activeElement;
      resizeFocus.current =
        next !== compact && focused && el.contains(focused)
          ? focused.closest<HTMLElement>('[data-ar-entity]')?.dataset.arEntity
          : undefined;
      setCompact(next);
    };
    const observer = new ResizeObserver(update);
    update();
    observer.observe(el);
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, [minWidth, compact, total]);
  useLayoutEffect(() => {
    if (page !== current) setPage(current);
    if (!focusPage.current) return;
    focusPage.current = false;
    const first = panel.current?.querySelector<HTMLElement>('[data-ar-row]');
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: 'start' });
  }, [current, page]);
  const changeSort = ({ key, sortOrder }: { key: string; sortOrder: Order }) => {
    setSortKey(key || undefined);
    setOrder(sortOrder);
    setPage(1);
  };
  const options = columns.flatMap((c) => {
    if (!c.isSortable || !c.key || typeof c.content !== 'string') return [];
    const label = c.content;
    return (['ASC', 'DESC'] as const).map((sortOrder) => ({
      key: String(c.key),
      sortOrder,
      value: String(c.key) + sortOrder,
      label: label + ' · ' + t(sortOrder === 'ASC' ? 'table.sort.asc' : 'table.sort.desc'),
    }));
  });
  if (options.length)
    options.unshift({
      key: '',
      sortOrder: 'ASC',
      value: 'original',
      label: t('table.sort.initial'),
    });
  const headings = columns.map((c) =>
    c.isSortable
      ? {
          ...c,
          // Atlaskit selects by current order. Name the next action.
          ascendingSortTooltip: t('table.sort.down'),
          descendingSortTooltip: t('table.sort.up'),
          buttonAriaRoleDescription: t('table.sort.button'),
        }
      : c,
  );
  const action = columns.findIndex((c) => ['actions', 'act', 'menu'].includes(String(c.key)));
  const move = (next: number) => {
    onPageChange?.();
    focusPage.current = true;
    setPage(next);
  };
  const visible =
    compact || beforeRows
      ? sortedPage(
          rows ?? [],
          columns.findIndex((c) => sortKey !== undefined && c.key === sortKey),
          order,
          offset,
          size,
        )
      : [];
  const label = t('table.pager.label');
  const prev = t('table.page.previous'),
    next = t('table.page.next');
  return (
    <>
      {beforeRows?.(visible.map((row) => String(row.key)))}
      <div className="table-wrap" ref={panel}>
        {compact && !rows?.length && props.emptyView ? (
          props.emptyView
        ) : compact && rows?.length ? (
          <Box data-ar-list="" aria-busy={props.isLoading}>
            <Stack space="space.100">
              {props.caption}
              {options.length > 0 ? (
                <FormField label={t('table.sort.label')}>
                  {(id) => (
                    <OptionPicker
                      aria-label={t('table.sort.label')}
                      inputId={id}
                      spacing="default"
                      options={options}
                      value={
                        options.find((o) => o.key === sortKey && o.sortOrder === order) ??
                        options[0]
                      }
                      onChange={(option) => {
                        if (option) changeSort(option);
                      }}
                    />
                  )}
                </FormField>
              ) : null}
              {visible.map((row) => (
                <Box
                  as="article"
                  tabIndex={-1}
                  data-ar-row=""
                  key={row.key}
                  xcss={styles.item}
                  backgroundColor={row.isHighlighted ? 'color.background.selected' : undefined}
                >
                  <Stack space="space.075">
                    {row.cells.map((cell, i) => {
                      if (i === action && action > 0) return null;
                      const heading = columns[i]?.content;
                      return (
                        <Inline
                          key={columns[i]?.key ?? i}
                          space="space.100"
                          alignBlock="center"
                          spread="space-between"
                          shouldWrap
                        >
                          <Box xcss={styles.value}>
                            <Inline space="space.100" alignBlock="center" shouldWrap>
                              {typeof heading === 'string' && heading ? (
                                <Text size="small" color="color.text.subtle">
                                  {heading}
                                </Text>
                              ) : null}
                              <Box xcss={styles.value}>{cell.content}</Box>
                            </Inline>
                          </Box>
                          {i === 0 && action > 0 ? row.cells[action]?.content : null}
                        </Inline>
                      );
                    })}
                  </Stack>
                </Box>
              ))}
              <ListPager
                label={label}
                current={current}
                size={size}
                total={total}
                loading={props.isLoading}
                move={move}
              />
            </Stack>
          </Box>
        ) : (
          <DynamicTable
            {...props}
            head={head ? { ...head, cells: headings } : undefined}
            rows={rows}
            rowsPerPage={rowsPerPage}
            page={current}
            onSetPage={(next) => {
              rememberPage(next);
              onPageChange?.();
              setPage(next);
            }}
            sortKey={sortKey}
            sortOrder={sortKey ? order : undefined}
            onSort={changeSort}
            paginationi18n={{ prev, next, label, pageLabel: t('table.page.label') }}
          />
        )}
      </div>
    </>
  );
}

export function ListPager({
  label,
  current,
  size,
  total,
  loading,
  move,
}: {
  label: string;
  current: number;
  size: number;
  total: number;
  loading?: boolean;
  move: (page: number) => void;
}) {
  if (total <= size) return null;
  const offset = (current - 1) * size;
  const prev = t('table.page.previous'),
    next = t('table.page.next');
  return (
    <Box as="nav" aria-label={label}>
      <Inline space="space.100" alignBlock="center" alignInline="end" shouldWrap>
        <Box role="status">
          <Text color="color.text.subtle">
            {t('table.page.range', {
              from: offset + 1,
              to: Math.min(offset + size, total),
              total,
            })}
          </Text>
        </Box>
        <IconButton
          icon={ChevronLeftIcon}
          label={prev}
          isDisabled={current === 1 || loading}
          onClick={() => move(current - 1)}
        />
        <IconButton
          icon={ChevronRightIcon}
          label={next}
          isDisabled={offset + size >= total || loading}
          onClick={() => move(current + 1)}
        />
      </Inline>
    </Box>
  );
}
