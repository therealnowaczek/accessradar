import {
  Children,
  Component,
  isValidElement,
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { IconButton } from '@atlaskit/button/new';
import LinkStyleButton from '@atlaskit/button/standard-button';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import DropdownMenu, { DropdownItem, DropdownItemGroup } from '@atlaskit/dropdown-menu';
import { ErrorMessage, HelperMessage, Label } from '@atlaskit/form';
import Heading from '@atlaskit/heading';
import LockIcon from '@atlaskit/icon/core/lock-locked';
import ShowMoreIcon from '@atlaskit/icon/core/show-more-horizontal';
import Lozenge from '@atlaskit/lozenge';
import AdsPageHeader from '@atlaskit/page-header';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Toggle from '@atlaskit/toggle';
import Tooltip from '@atlaskit/tooltip';
import { DatePicker } from '@atlaskit/datetime-picker';
import {
  dateError,
  datePlaceholder,
  formatIsoDate,
  getFormatLocale,
  isInvalidDateText,
  parseDateInput,
} from './format';

export { dateHelper } from './format';
import { t } from './i18n';

export { BrandHeader, BrandMark } from './brand';

// Every widget here is an Atlassian Design System component or primitive (Box, Stack, Inline,
// Grid, Text) styled with ADS tokens. styles.css only holds layout glue for the Forge iframe
// (pinned header, scroll areas, the ≤768px single-scroll layout).

/** True while the viewport is at most `px` wide. */
export function useMaxWidth(px: number): boolean {
  const query = `(max-width: ${px}px)`;
  const [match, setMatch] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const update = () => setMatch(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return match;
}

/**
 * App shell. ≥1024px: 240px sidebar + content pane. ≤1023px (CSS): the sidebar leaves the layout
 * and a top bar opens the same navigation as an overlay (AdminNav). ≤768px: the whole page
 * scrolls as one.
 */
export function SplitLayout({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return (
    <div className="split-layout">
      <aside className="split-sidebar">{sidebar}</aside>
      <div className="split-main">{children}</div>
    </div>
  );
}

/**
 * Header stays pinned at the top; only the content below it scrolls.
 * `fixed` is for pages with tabs: the page does not scroll, the content owns its scroll areas
 * (see PageTabs) so the tab bar stays pinned.
 */
export function PageFrame({
  header,
  notice,
  children,
  fixed = false,
}: {
  header: ReactNode;
  /** Pinned under the header (e.g. a refresh error while the old data stays on screen). */
  notice?: ReactNode;
  children: ReactNode;
  fixed?: boolean;
}) {
  return (
    <div className="page-frame">
      {header}
      {notice ? <div className="page-notice">{notice}</div> : null}
      <main className={fixed ? 'page-fixed' : 'page-scroll'}>{children}</main>
    </div>
  );
}

/** Refresh failed but data from the last load is still shown: a pinned notice with retry (R-10.13). */
export function staleNotice(
  load: { data?: unknown; error?: string; reload: () => unknown },
  title = t('shared.couldNotRefresh'),
) {
  return load.error && load.data ? (
    <ErrorState title={title} message={load.error} retry={() => void load.reload()} />
  ) : undefined;
}

/** Keeps a failing tab panel from blanking the whole page: the error and a retry, inside the panel. */
export class PanelErrorBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <ErrorState
        title={t('ui.thisTabCouldNotBeShown')}
        message={this.state.error}
        retry={() => this.setState({ error: null })}
      />
    );
  }
}

/**
 * Scrolling area for one tab panel, with its own error boundary. Always wrap panel content in
 * this (ADS TabPanel is a flex row).
 */
export function PageScroll({ children }: { children: ReactNode }) {
  return (
    <div className="page-scroll">
      <PanelErrorBoundary>
        <Stack space="space.300">{children}</Stack>
      </PanelErrorBoundary>
    </div>
  );
}

/**
 * Page with tabs (use inside `PageFrame fixed` with `PageHeader flush`):
 * `<PageTabs><Tabs><TabList>…</TabList><TabPanel><PageScroll>…</PageScroll></TabPanel></Tabs></PageTabs>`.
 * TabList is the first direct child of Tabs (Atlaskit contract); styles.css pins it and adds the
 * fade under its line.
 */
export function PageTabs({ children }: { children: ReactNode }) {
  return <div className="page-tabs">{children}</div>;
}

/** Content pinned between the page header and the tab bar (pickers, a summary line). */
export function PagePinned({ children }: { children: ReactNode }) {
  return (
    <div className="page-pinned">
      <Stack space="space.150">{children}</Stack>
    </div>
  );
}

/**
 * Pull full-width meta up under the title row: cancel ADS title/actions end (space.100) and outer
 * end (space.200), leaving Stack space.100 between title and description.
 */
const pageHeaderTightenStyles = xcss({ marginBlockEnd: 'space.negative.300' });
/** Restore the AdsPageHeader outer end margin after the tighten pull. */
const pageHeaderWithMetaStyles = xcss({ paddingBlockEnd: 'space.200' });

/**
 * Collapse header actions: max 2 visible (primary last + one secondary). At ≤900px only
 * primary stays visible. Overflow goes in Atlaskit DropdownMenu "More".
 */
function collapseHeaderActions(actions: ReactNode, compact: boolean): ReactNode {
  const items = Children.toArray(actions).filter(Boolean);
  const maxVisible = compact ? 1 : 2;
  if (items.length <= maxVisible) {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap={false}>
        {items}
      </Inline>
    );
  }
  const primary = items[items.length - 1];
  const earlier = items.slice(0, -1);
  const visibleExtra = compact ? [] : earlier.slice(-1);
  const overflow = compact ? earlier : earlier.slice(0, -1);
  return (
    <Box xcss={pageHeaderActionsStyles}>
      <Inline space="space.100" alignBlock="center" shouldWrap={false}>
        {overflow.length > 0 ? <MoreHeaderActions items={overflow} /> : null}
        {visibleExtra}
        {primary}
      </Inline>
    </Box>
  );
}

function actionLabel(node: ReactNode, fallback: string): string {
  if (!isValidElement(node)) return fallback;
  const props = node.props as { label?: string; children?: ReactNode };
  if (typeof props.label === 'string' && props.label.trim()) return props.label;
  if (typeof props.children === 'string' && props.children.trim()) return props.children;
  return fallback;
}

function MoreHeaderActions({ items }: { items: ReactNode[] }) {
  return (
    <DropdownMenu
      placement="bottom-end"
      shouldRenderToParent
      trigger={({ triggerRef, ...props }) => (
        <IconButton {...props} ref={triggerRef} icon={ShowMoreIcon} label={t('ui.moreActions')} />
      )}
    >
      <DropdownItemGroup>
        {items.map((item, index) => {
          if (!isValidElement(item)) return null;
          const props = item.props as {
            onClick?: (e: React.MouseEvent) => void;
            isDisabled?: boolean;
            children?: ReactNode;
          };
          return (
            <DropdownItem
              key={index}
              isDisabled={props.isDisabled}
              onClick={(e) => props.onClick?.(e as unknown as React.MouseEvent)}
            >
              {actionLabel(item, t('ui.actionN', { n: index + 1 }))}
            </DropdownItem>
          );
        })}
      </DropdownItemGroup>
    </DropdownMenu>
  );
}

const pageHeaderActionsStyles = xcss({ flexShrink: 0 });

export type PageBreadcrumb = { text: string; onClick?: () => void };

/** ADS breadcrumbs for detail/child pages (R-3.15–3.20). Last item is the current page (no link). */
export function pageBreadcrumbs(items: PageBreadcrumb[]): ReactElement {
  return (
    <Breadcrumbs maxItems={4}>
      {items.map((item, i) => (
        <BreadcrumbsItem
          key={`${item.text}-${i}`}
          text={item.text}
          onClick={
            item.onClick
              ? (e) => {
                  e.preventDefault();
                  item.onClick?.();
                }
              : undefined
          }
          href={item.onClick ? '#' : undefined}
        />
      ))}
    </Breadcrumbs>
  );
}

/**
 * ADS PageHeader (R-3.9–3.20). Put the primary action LAST. Title truncates to one line with
 * Tooltip for the full string. Status/description sit under the title — never between title and
 * actions. ≤~900px: only primary visible (rest in More) and actions wrap to their own row below.
 * Detail pages pass `breadcrumbs` (not a Back / “All X” action).
 */
export function PageHeader({
  title,
  description,
  status,
  actions,
  breadcrumbs,
  flush = false,
}: {
  title: string;
  description?: string;
  status?: ReactNode;
  actions?: ReactNode;
  /** Detail/child trail via `@atlaskit/breadcrumbs` (R-3.15+). */
  breadcrumbs?: ReactElement;
  /** Pages with tabs: the tab bar replaces the separator under the header. */
  flush?: boolean;
}) {
  // ≤900px (shared breakpoint, R-1.16): actions below the title, only the primary outside More.
  const stackActions = useMaxWidth(900);
  const actionRow = actions ? (
    <div className="page-header-actions">{collapseHeaderActions(actions, stackActions)}</div>
  ) : null;
  const meta =
    status || description ? (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {status}
        {description ? <Text color="color.text.subtle">{description}</Text> : null}
      </Inline>
    ) : null;
  const titleNode = (
    <Tooltip content={title}>
      {(tooltipProps) => (
        <span {...tooltipProps}>
          <Heading size="large" as="h1">
            {title}
          </Heading>
        </span>
      )}
    </Tooltip>
  );
  const header = (
    <AdsPageHeader
      breadcrumbs={breadcrumbs}
      actions={!stackActions && actionRow ? (actionRow as unknown as ReactElement) : undefined}
      truncateTitle
      disableTitleStyles
    >
      {titleNode}
    </AdsPageHeader>
  );
  return (
    <header className={flush ? 'page-header is-flush' : 'page-header'}>
      {!meta && !stackActions ? (
        header
      ) : (
        <Box xcss={meta ? pageHeaderWithMetaStyles : undefined}>
          <Stack space="space.100">
            {meta ? <Box xcss={pageHeaderTightenStyles}>{header}</Box> : header}
            {meta}
            {stackActions ? actionRow : null}
          </Stack>
        </Box>
      )}
    </header>
  );
}

const sectionHeaderStyles = xcss({ minWidth: '0' });

export function SectionHeader({
  title,
  description,
  status,
  action,
  as = 'h2',
}: {
  title: ReactNode;
  description?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  as?: 'h2' | 'h3';
}) {
  return (
    <Inline space="space.200" alignBlock="center" spread="space-between" shouldWrap>
      <Box xcss={sectionHeaderStyles}>
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Heading size="medium" as={as}>
              {title}
            </Heading>
            {status}
          </Inline>
          {description ? (
            <Text as="p" color="color.text.subtle">
              {description}
            </Text>
          ) : null}
        </Stack>
      </Box>
      {action}
    </Inline>
  );
}

/** KPI tiles: 4 per row, 2 at ≤900px, 1 at ≤520px (layout glue in styles.css, R-8.1). */
export function MetricGrid({ children }: { children: ReactNode }) {
  return <div className="metric-grid">{children}</div>;
}

const metricStyles = xcss({
  minWidth: '0',
  padding: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface.raised',
  overflowWrap: 'anywhere',
});

/** The KPI tile surface (shared by Metric and its skeleton). */
export function MetricTile({ children }: { children: ReactNode }) {
  return <Box xcss={metricStyles}>{children}</Box>;
}

/** One KPI tile: ADS Box on the raised surface with label, value (Heading) and hint. */
export function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <MetricTile>
      <Stack space="space.050">
        <Text size="small" color="color.text.subtle">
          {label}
        </Text>
        <Heading size="medium" as="span">
          {value}
        </Heading>
        {hint ? (
          <Text size="small" color="color.text.subtlest">
            {hint}
          </Text>
        ) : null}
      </Stack>
    </MetricTile>
  );
}

/**
 * The one date input: ADS DatePicker. The value stays an ISO date (YYYY-MM-DD). Displayed and
 * typed dates follow the user's Jira locale (owner decision 2026-11-11): "12/1/2026" is
 * December 1 in en-US and 12 January in en-GB; ISO is always accepted; the calendar works with
 * the mouse. Text that is not a date shows an ADS field error under the field (the picker itself
 * keeps the last valid value, which used to be the only feedback: E2E phase 0 finding 3).
 */
export function DateField({
  id,
  value,
  onChange,
  describedBy,
}: {
  id?: string;
  value: string;
  onChange: (iso: string) => void;
  describedBy?: string;
}) {
  const locale = getFormatLocale();
  const errorId = `${useId()}-error`;
  const [invalid, setInvalid] = useState(false);
  // The raw input text is read when the user leaves the field or presses Enter.
  const check = (target: EventTarget | null) => {
    if (target instanceof HTMLInputElement) setInvalid(isInvalidDateText(target.value, locale));
  };
  return (
    <Stack space="space.050">
      <Box
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === 'Enter') check(e.target);
        }}
      >
        {/* Atlaskit shows its sample date 2/18/1993 when placeholder is omitted; the format hint stays in the helper text (aria-describedby). */}
        {/* eslint-disable-next-line @atlaskit/design-system/no-placeholder */}
        <DatePicker
          id={id}
          value={value}
          onChange={(iso) => {
            setInvalid(false);
            onChange(iso);
          }}
          onBlur={(e: { target: EventTarget | null }) => check(e.target)}
          locale={locale}
          placeholder={datePlaceholder(locale)}
          formatDisplayLabel={(iso) => formatIsoDate(iso, locale)}
          isInvalid={invalid}
          aria-describedby={
            [describedBy, invalid ? errorId : null].filter(Boolean).join(' ') || undefined
          }
          shouldShowCalendarButton
          parseInputValue={(text) => parseDateInput(text, locale) ?? new Date(NaN)}
        />
      </Box>
      {invalid ? (
        <Box id={errorId}>
          <ErrorMessage>{dateError(locale)}</ErrorMessage>
        </Box>
      ) : null}
    </Stack>
  );
}

export function ErrorState({
  title,
  message,
  retry,
  headingLevel = 'h2',
}: {
  title: string;
  message: string;
  retry: () => void;
  headingLevel?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <SectionMessage
      appearance="error"
      title={title}
      headingLevel={headingLevel}
      actions={<SectionMessageAction onClick={retry}>{t('ui.tryAgain')}</SectionMessageAction>}
    >
      <Text as="p">{message}</Text>
    </SectionMessage>
  );
}

const PILL_APPEARANCE = {
  neutral: 'default',
  info: 'inprogress',
  success: 'success',
  warning: 'moved',
  danger: 'removed',
  discovery: 'discovery',
} as const;

const pillSlotStyles = xcss({ display: 'inline-flex', flexShrink: 0 });

/** Small status badge. Always an Atlaskit Lozenge; tone maps onto its appearance. */
export function Pill({
  tone = 'neutral',
  children,
}: {
  tone?: keyof typeof PILL_APPEARANCE;
  children: ReactNode;
}) {
  return (
    <Box as="span" xcss={pillSlotStyles}>
      <Lozenge appearance={PILL_APPEARANCE[tone]}>{children}</Lozenge>
    </Box>
  );
}

/**
 * Inline text link that acts on the page (navigate, open a drawer). The new ADS Button has no
 * link appearance, so this uses the standard Button's `link` appearance.
 */
export function LinkButton({
  onClick,
  isDisabled = false,
  children,
}: {
  onClick: () => void;
  isDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <LinkStyleButton appearance="link" spacing="none" isDisabled={isDisabled} onClick={onClick}>
      {children}
    </LinkStyleButton>
  );
}

/** Secondary text (descriptions, hints, empty cells): ADS Text in the subtle colour. */
export function Subtle({
  children,
  block = false,
  size,
}: {
  children: ReactNode;
  /** Render as a paragraph (own line) instead of inline text. */
  block?: boolean;
  size?: 'small' | 'medium';
}) {
  return (
    <Text as={block ? 'p' : 'span'} color="color.text.subtle" size={size}>
      {children}
    </Text>
  );
}

const noWrapStyles = xcss({ whiteSpace: 'nowrap' });
const wrapAnywhereStyles = xcss({ overflowWrap: 'anywhere' });

/** Keeps dates and short identifiers on one line inside table cells. */
export function NoWrap({ children }: { children: ReactNode }) {
  return (
    <Box as="span" xcss={noWrapStyles}>
      {children}
    </Box>
  );
}

/** Lets long paths and hashes break anywhere instead of widening a table column. */
export function WrapAnywhere({ children }: { children: ReactNode }) {
  return (
    <Box as="span" xcss={wrapAnywhereStyles}>
      {children}
    </Box>
  );
}

const listStyles = xcss({ listStyle: 'none', margin: 'space.0', padding: 'space.0' });
const listItemStyles = xcss({
  paddingBlock: 'space.075',
  borderBlockEndWidth: 'border.width',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'color.border',
  ':last-child': { borderBlockEndStyle: 'none' },
});
const looseListItemStyles = xcss({ paddingBlock: 'space.150' });

/** Unstyled list on dividers (ADS Stack + Box). */
export function DividedList({ children }: { children: ReactNode }) {
  return (
    <Stack as="ul" xcss={listStyles}>
      {children}
    </Stack>
  );
}

/** One row of a DividedList: an inline row, or `loose` (stacked, more padding) for rows with a heading and nested paths. */
export function DividedListItem({
  children,
  loose = false,
}: {
  children: ReactNode;
  loose?: boolean;
}) {
  return (
    <Box as="li" xcss={[listItemStyles, loose && looseListItemStyles]}>
      {loose ? (
        <Stack space="space.050">{children}</Stack>
      ) : (
        <Inline space="space.100" alignBlock="baseline" shouldWrap>
          {children}
        </Inline>
      )}
    </Box>
  );
}

/** Indented "↳ path" lines explaining how access is granted. */
export function PathList({ paths }: { paths: string[] }) {
  return (
    <Stack as="ul" xcss={listStyles} space="space.025">
      {paths.map((path, i) => (
        <Box as="li" key={i}>
          <Text color="color.text.subtlest">↳ </Text>
          <Text color="color.text.subtle">{path}</Text>
        </Box>
      ))}
    </Stack>
  );
}

/**
 * Labelled form control: ADS Label above the control, optional ADS HelperMessage below. The
 * helper sits in an element with `helperId` so the control can reference it via aria-describedby.
 */
export function FormField({
  label,
  helper,
  children,
}: {
  label: ReactNode;
  helper?: ReactNode;
  children: (id: string, helperId: string) => ReactNode;
}) {
  const id = useId();
  const helperId = `${id}-helper`;
  return (
    <Stack space="space.050">
      <Label htmlFor={id}>{label}</Label>
      {children(id, helperId)}
      {helper ? (
        <Box id={helperId}>
          <HelperMessage>{helper}</HelperMessage>
        </Box>
      ) : null}
    </Stack>
  );
}

const toggleRowStyles = xcss({
  whiteSpace: 'nowrap',
  // ADS Toggle insets its track; pull it back so it lines up with the fields.
  marginInlineStart: 'space.negative.075',
});

/**
 * The one on/off setting control: ADS Toggle with the setting name as regular body text beside it
 * and optional helper text below. The accessible name comes from the Toggle's `label`. (ADS Text
 * cannot render a <label>, so clicking the text does not flip the switch.)
 */
export function ToggleField({
  label,
  isChecked,
  onChange,
  helper,
  isDisabled,
}: {
  label: string;
  isChecked: boolean;
  onChange: (value: boolean) => void;
  helper?: ReactNode;
  isDisabled?: boolean;
}) {
  const id = useId();
  return (
    <Stack>
      <Box xcss={toggleRowStyles}>
        <Inline space="space.100" alignBlock="center">
          <Toggle
            id={id}
            label={label}
            isChecked={isChecked}
            isDisabled={isDisabled}
            onChange={(event) => onChange(event.target.checked)}
          />
          <Text>{label}</Text>
        </Inline>
      </Box>
      {helper ? <HelperMessage>{helper}</HelperMessage> : null}
    </Stack>
  );
}

/** Group heading for a RadioGroup: ADS Text styled like a field label, which names the group. */
export function RadioField({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <Box role="group" aria-labelledby={id}>
      <Stack space="space.050">
        <Text id={id} as="span" size="small" weight="bold" color="color.text.subtle">
          {label}
        </Text>
        {children}
      </Stack>
    </Box>
  );
}

const detailsStyles = xcss({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, auto) minmax(0, 1fr)',
  rowGap: 'space.100',
  columnGap: 'space.150',
  margin: 'space.0',
  padding: 'space.0',
  maxWidth: '35rem',
});
const detailTermStyles = xcss({ margin: 'space.0' });
const detailValueStyles = xcss({ margin: 'space.0', overflowWrap: 'anywhere', minWidth: '0' });

/** Definition list (ADS Grid of term / value pairs, no nested cards). */
export function Details({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <Box as="dl" xcss={detailsStyles}>
      {rows.map(([term, value]) => (
        <DetailsRow key={term} term={term} value={value} />
      ))}
    </Box>
  );
}

function DetailsRow({ term, value }: { term: string; value: ReactNode }) {
  return (
    <>
      <Box as="dt" xcss={detailTermStyles}>
        <Text color="color.text.subtle">{term}</Text>
      </Box>
      <Box as="dd" xcss={detailValueStyles}>
        {value}
      </Box>
    </>
  );
}

/** Toolbar row above tables: search, filters, actions. Wraps on narrow screens. */
export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <Inline space="space.150" alignBlock="center" shouldWrap>
      {children}
    </Inline>
  );
}

type FilterSize = 'narrow' | 'medium' | 'wide' | 'fill';
const FILTER_SIZE_CLASS: Record<FilterSize, string> = {
  narrow: 'filter-control is-narrow',
  medium: 'filter-control',
  wide: 'filter-control is-wide',
  fill: 'filter-control is-fill',
};

/** Width slot for a filter-bar control (layout glue: fixed widths, flexible below 768px). */
export function FilterControl({
  size = 'medium',
  children,
}: {
  size?: FilterSize;
  children: ReactNode;
}) {
  return <div className={FILTER_SIZE_CLASS[size]}>{children}</div>;
}

/**
 * The one Select for filter bars: compact, labelled for screen readers, and its menu is fixed so it
 * is never clipped by the scrolling page. No placeholder: every option list has a value for "none".
 */
export function FilterSelect<T extends { label: string; value: string | number }>({
  label,
  options,
  value,
  onChange,
  size = 'medium',
  isSearchable = false,
  inputId,
}: {
  label: string;
  options: T[];
  value: T | null | undefined;
  onChange: (option: T | null) => void;
  size?: FilterSize;
  isSearchable?: boolean;
  inputId?: string;
}) {
  return (
    <FilterControl size={size}>
      <Select<T>
        inputId={inputId}
        aria-label={label}
        options={options}
        value={value ?? null}
        onChange={(option) => onChange((option as T | null) ?? null)}
        spacing="compact"
        isSearchable={isSearchable}
        menuPosition="fixed"
      />
    </FilterControl>
  );
}

/** Discovery-colored lozenge marking a feature that needs the Advanced plan. */
export function AdvancedBadge() {
  return <Pill tone="discovery">{t('planGate.badge')}</Pill>;
}

const planNoteStyles = xcss({
  paddingBlock: 'space.100',
  paddingInline: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'dashed',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
});

/**
 * One quiet line for a locked feature: lock icon, Advanced badge, the benefit and the admin hint.
 * Use alone when there is nothing meaningful to preview.
 */
export function PlanNote({ benefit }: { benefit: string }) {
  return (
    <Box xcss={planNoteStyles} role="note">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <LockIcon label="" size="small" color="currentColor" />
        <AdvancedBadge />
        <Text color="color.text.subtle">
          {benefit} {t('planGate.advancedHint')}
        </Text>
      </Inline>
    </Box>
  );
}

const planSampleStyles = xcss({ position: 'relative' });
const planCaptionStyles = xcss({
  position: 'absolute',
  insetBlockStart: 'space.0',
  insetInlineEnd: 'space.0',
});

/**
 * Locked panel with a section header: a faded, non-interactive sample of the real panel (made-up
 * data) above a PlanNote. Unlocked it renders its children untouched; without children it renders
 * only the PlanNote.
 */
export function PlanGate({
  locked,
  benefit,
  children,
}: {
  locked: boolean;
  benefit: string;
  children?: ReactNode;
}) {
  if (!locked) return <>{children}</>;
  return (
    <Stack space="space.100">
      {children ? (
        <Box xcss={planSampleStyles}>
          {/* Layout glue (styles.css): fixed-height, faded, non-interactive preview. */}
          <div className="plan-gate-preview" aria-hidden="true">
            {children}
          </div>
          <Box as="span" xcss={planCaptionStyles} aria-hidden="true">
            <Text size="small" color="color.text.subtlest">
              {t('planGate.sample')}
            </Text>
          </Box>
        </Box>
      ) : null}
      <PlanNote benefit={benefit} />
    </Stack>
  );
}
