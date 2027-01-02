import { EntityLabel } from './EntityLabel';
import { RadioGroup } from '@atlaskit/radio';
import { useNavigationResizeFocus } from './useNavigationResizeFocus';
import { ProgressButton } from './ProgressButton';
import { OptionPicker } from './OptionPicker';
import { ActionNotice } from './Toast';
import ChevronRightIcon from '@atlaskit/icon/core/chevron-right';
import { calendarText } from './optionText';
import { cssMap as compiledCssMap } from '@compiled/react';
import { Box } from '@atlaskit/primitives/compiled/box';
import { Stack } from '@atlaskit/primitives/compiled/stack';
import { cssMap, cx } from '@atlaskit/css';
import { token } from '@atlaskit/tokens';
import {
  Children,
  Fragment,
  Component,
  isValidElement,
  useEffect,
  useId,
  useCallback,
  useRef,
  useState,
  type Ref,
  type KeyboardEvent,
  type FocusEvent,
  type ReactElement,
  type ComponentProps,
  type ReactNode,
} from 'react';
import Button from '@atlaskit/button/default/button';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import { ErrorMessage, HelperMessage, Label, RequiredAsterisk } from '@atlaskit/form';
import Heading from '@atlaskit/heading';
import LockIcon from '@atlaskit/icon/core/lock-locked';
import Lozenge from '@atlaskit/lozenge';
import AdsPageHeader from '@atlaskit/page-header';
import { Inline, Text } from '@atlaskit/primitives';
import { MetricText } from '@atlaskit/primitives/compiled/metric-text';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Toggle from '@atlaskit/toggle';
import Tooltip from '@atlaskit/tooltip';
import DatePicker from './LocalizedDatePicker';
import {
  dateError,
  datePlaceholder,
  formatIsoDate,
  getFormatLocale,
  dateInputIso,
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
  useNavigationResizeFocus();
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
      <ActionNotice page />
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

  static getDerivedStateFromError() {
    return { error: t('ui.panelRecovery') };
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
 * `<PageTabs label={label}><Tabs><TabList>…</TabList><TabPanel><PageScroll>…</PageScroll></TabPanel></Tabs></PageTabs>`.
 * TabList is the first direct child of Tabs (Atlaskit contract); styles.css pins it and adds the
 * fade under its line.
 */
export function PageTabs({ label, children }: { label: string; children: ReactNode }) {
  // ADS TabList accepts only children. Name the local list, including while loading.
  const nameList = useCallback(
    (node: HTMLDivElement | null) => {
      node?.querySelector('[role="tablist"]')?.setAttribute('aria-label', label);
    },
    [label],
  );
  return (
    <div ref={nameList} className="page-tabs">
      {children}
    </div>
  );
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
const pageHeaderTightenStyles = cssMap({ root: { marginBlockEnd: token('space.negative.300') } });
/** Restore the AdsPageHeader outer end margin after the tighten pull. */
const pageHeaderWithMetaStyles = cssMap({ root: { paddingBlockEnd: token('space.200') } });

function flattenActions(actions: ReactNode): ReactNode[] {
  return Children.toArray(actions).flatMap((item) =>
    isValidElement<{ children: ReactNode }>(item) && item.type === Fragment
      ? flattenActions(item.props.children)
      : [item],
  );
}

export type PageBreadcrumb = { text: string; onClick?: () => void };

/** ADS breadcrumbs for detail/child pages (R-3.15–3.20). Last item is the current page (no link). */
export function pageBreadcrumbs(items: PageBreadcrumb[]): ReactElement {
  return (
    <Breadcrumbs>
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
 * actions. ≤~900px: actions wrap to their own row below.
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
  const compact = useMaxWidth(900);
  const stackActions = compact || flattenActions(actions).length > 1;
  const actionRow = actions ? (
    <div className="page-header-actions">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {actions}
      </Inline>
    </div>
  ) : null;
  const meta =
    status || description ? (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {status}
        {description ? <Text color="color.text.subtle">{description}</Text> : null}
      </Inline>
    ) : null;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleNode = (
    <Tooltip
      content={title}
      isScreenReaderAnnouncementDisabled
      canAppear={() => {
        const heading = titleRef.current;
        return (
          !!heading &&
          heading.scrollWidth > heading.clientWidth &&
          getComputedStyle(heading).overflowX !== 'visible'
        );
      }}
    >
      {(tooltipProps) => (
        <span {...tooltipProps}>
          <Heading ref={titleRef} size="large" as="h1">
            {title}
          </Heading>
        </span>
      )}
    </Tooltip>
  );
  const header = (
    <AdsPageHeader
      breadcrumbs={breadcrumbs}
      actions={!stackActions && actionRow ? actionRow : undefined}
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
        <Box xcss={meta ? pageHeaderWithMetaStyles.root : undefined}>
          <Stack space="space.100">
            {meta ? <Box xcss={pageHeaderTightenStyles.root}>{header}</Box> : header}
            {meta}
            {stackActions ? actionRow : null}
          </Stack>
        </Box>
      )}
    </header>
  );
}

const sectionHeaderStyles = cssMap({ root: { minWidth: '0' } });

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
      <Box xcss={sectionHeaderStyles.root}>
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Heading size="small" as={as}>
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

const metricStyles = cssMap({
  root: {
    minWidth: '0',
    padding: token('space.150'),
    borderWidth: token('border.width'),
    borderStyle: 'solid',
    borderColor: token('color.border'),
    borderRadius: token('radius.large'),
    overflowWrap: 'anywhere',
  },
});

/** The KPI tile surface (shared by Metric and its skeleton). */
export function MetricTile({
  children,
  overall = false,
}: {
  children: ReactNode;
  overall?: boolean;
}) {
  return (
    <Box
      data-ar-metric={overall ? 'overall' : 'standard'}
      backgroundColor={overall ? 'color.background.neutral' : 'elevation.surface.raised'}
      xcss={metricStyles.root}
    >
      {children}
    </Box>
  );
}

/** One summary can carry the primary value treatment. */
export function Metric({
  label,
  value,
  hint,
  overall = false,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  overall?: boolean;
}) {
  return (
    <MetricTile overall={overall}>
      <Text weight="medium">{label}</Text>
      <Box data-ar-value="">
        <MetricText size="medium">
          {typeof value === 'number'
            ? new Intl.NumberFormat(getFormatLocale()).format(value)
            : value}
        </MetricText>
      </Box>
      {hint ? (
        <Text size="small" color="color.text.subtlest">
          {hint}
        </Text>
      ) : null}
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
  label,
  required = false,
  id,
  value,
  onChange,
  describedBy,
  error,
  onInvalidChange,
}: {
  label: string;
  required?: boolean;
  id?: string;
  value: string;
  onChange: (iso: string) => void;
  describedBy?: string;
  error?: string;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  const locale = getFormatLocale();
  const errorId = `${useId()}-error`;
  const [invalid, setInvalid] = useState(false);
  // The ADS calendar button can receive focus inside the picker. Capture the typed
  // day before the combobox clears it on blur and keep rejected text available for correction.
  const [typed, setTyped] = useState('');
  function commit(text: string) {
    if (!text.trim()) return true;
    const iso = dateInputIso(text, locale);
    setInvalid(!iso);
    onInvalidChange?.(!iso);
    if (!iso) return false;
    setTyped('');
    if (value !== iso) onChange(iso);
    return true;
  }
  return (
    <Stack space="space.050">
      <Box
        data-field-invalid={invalid || Boolean(error)}
        onBlurCapture={(event: FocusEvent) => {
          if (event.target instanceof HTMLInputElement && typed) commit(typed);
        }}
        onKeyDownCapture={(e: KeyboardEvent) => {
          if (
            e.key === 'Enter' &&
            !e.nativeEvent.isComposing &&
            e.target instanceof HTMLInputElement &&
            typed &&
            !commit(typed)
          ) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {/* Atlaskit shows its sample date 2/18/1993 when placeholder is omitted; the format hint stays in the helper text (aria-describedby). */}
        <DatePicker
          spacing="compact"
          {...calendarText(label)}
          isRequired={required}
          id={id}
          value={value}
          selectProps={{
            inputValue: typed,
            onInputChange: (text: string, { action }: { action: string }) => {
              if (action === 'input-change') {
                setTyped(text);
                if (!text || (invalid && dateInputIso(text, locale))) {
                  setInvalid(false);
                  onInvalidChange?.(false);
                }
              }
              return text;
            },
          }}
          onChange={(iso) => {
            setTyped('');
            setInvalid(false);
            onInvalidChange?.(false);
            onChange(iso);
          }}
          locale={locale}
          placeholder={datePlaceholder(locale)}
          formatDisplayLabel={(iso) => formatIsoDate(iso, locale)}
          isInvalid={invalid || Boolean(error)}
          aria-describedby={invalid || error ? errorId : describedBy}
          shouldShowCalendarButton
          parseInputValue={(text) => parseDateInput(text, locale) ?? new Date(NaN)}
        />
      </Box>
      {invalid || error ? (
        <Box id={errorId} aria-live="polite">
          <ErrorMessage iconLabel={t('message.error')}>
            {invalid ? dateError(locale) : error}
          </ErrorMessage>
        </Box>
      ) : null}
    </Stack>
  );
}

export function ErrorState({
  title,
  message,
  retry,
  retryRef,
  retrying,
  headingLevel = 'h2',
}: {
  title: string;
  message: string;
  retry: () => void;
  retryRef?: Ref<HTMLButtonElement>;
  retrying?: boolean;
  headingLevel?: 'h1' | 'h2' | 'h3';
}) {
  const guidance = message === t('api.somethingWentWrong') ? t('ui.panelRecovery') : message;
  return (
    <SectionMessage
      appearance="error"
      iconLabel={t('message.error')}
      title={title}
      headingLevel={headingLevel}
      actions={
        retryRef ? undefined : (
          <SectionMessageAction onClick={retry}>{t('ui.tryAgain')}</SectionMessageAction>
        )
      }
    >
      {retryRef ? (
        <Stack space="space.100">
          <Text as="p">{guidance}</Text>
          <Box>
            <ProgressButton ref={retryRef} onClick={retry} busy={retrying}>
              {t('ui.tryAgain')}
            </ProgressButton>
          </Box>
        </Stack>
      ) : (
        <Text as="p">{guidance}</Text>
      )}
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

const pillSlotStyles = cssMap({ root: { display: 'inline-flex', flexShrink: 0 } });

/** Small status badge. Always an Atlaskit Lozenge; tone maps onto its appearance. */
export function Pill({
  tone = 'neutral',
  children,
}: {
  tone?: keyof typeof PILL_APPEARANCE;
  children: ReactNode;
}) {
  return (
    <Box as="span" xcss={pillSlotStyles.root}>
      <Lozenge appearance={PILL_APPEARANCE[tone]}>{children}</Lozenge>
    </Box>
  );
}

/** Local navigation uses a button so Enter and Space work without an artificial URL. */
export function LinkButton({
  onClick,
  ariaLabel,
  isDisabled = false,
  children,
  opensDetails = false,
  entityId,
  current,
}: {
  onClick: () => void;
  ariaLabel?: string;
  isDisabled?: boolean;
  children: ReactNode;
  opensDetails?: boolean;
  entityId?: string;
  current?: boolean;
}) {
  return (
    <Button
      appearance="subtle"
      spacing="compact"
      isDisabled={isDisabled}
      onClick={onClick}
      aria-label={ariaLabel}
      data-ar-entity={entityId}
      aria-current={current || undefined}
      iconAfter={opensDetails && !entityId ? ChevronRightIcon : undefined}
    >
      {entityId ? (
        <EntityLabel selected={!!current} disabled={isDisabled}>
          {children}
        </EntityLabel>
      ) : (
        children
      )}
    </Button>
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

const noWrapStyles = cssMap({ root: { whiteSpace: 'nowrap' } });
const wrapAnywhereStyles = cssMap({ root: { overflowWrap: 'anywhere' } });

/** Keeps dates and short identifiers on one line inside table cells. */
export function NoWrap({ children }: { children: ReactNode }) {
  return (
    <Box as="span" xcss={noWrapStyles.root}>
      {children}
    </Box>
  );
}

/** Lets long paths and hashes break anywhere instead of widening a table column. */
export function WrapAnywhere({ children }: { children: ReactNode }) {
  return (
    <Box as="span" xcss={wrapAnywhereStyles.root}>
      {children}
    </Box>
  );
}

const listStyles = cssMap({
  root: { listStyle: 'none', margin: token('space.0'), padding: token('space.0') },
});
const listItemStyles = compiledCssMap({
  root: {
    paddingBlock: token('space.075'),
    borderBlockEndWidth: token('border.width'),
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: token('color.border'),
    '&:last-child': { borderBlockEndStyle: 'none' },
  },
});
const looseListItemStyles = cssMap({ root: { paddingBlock: token('space.150') } });

/** Unstyled list on dividers (ADS Stack + Box). */
export function DividedList({ children }: { children: ReactNode }) {
  return (
    <Stack as="ul" xcss={listStyles.root}>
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
    <Box as="li" xcss={cx(listItemStyles.root, loose && looseListItemStyles.root)}>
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
    <Stack as="ul" xcss={listStyles.root} space="space.025">
      {paths.map((path, i) => (
        <Box as="li" key={i}>
          <Text color="color.text.subtlest">↳ </Text>
          <Text color="color.text.subtle">{path}</Text>
        </Box>
      ))}
    </Stack>
  );
}

export function focusInvalidField(input?: HTMLElement | null) {
  input?.focus();
  // Native focus can leave a wrapped label above the drawer's scroll boundary.
  input?.closest('[data-form-field]')?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
}

export function RequiredLegend() {
  return (
    <Text as="p" color="color.text.subtle">
      {t('form.requiredLegend')} <RequiredAsterisk />
    </Text>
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
    <Stack space="space.050" data-form-field="">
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

const toggleRowStyles = cssMap({
  switch: { display: 'flex', flexShrink: 0 },
  root: {
    minWidth: '0',
    overflowWrap: 'anywhere',
    // ADS Toggle insets its track; pull it back so it lines up with the fields.
    marginInlineStart: token('space.negative.075'),
  },
});

/**
 * The one on/off setting control: ADS Toggle with the setting name as regular body text beside it
 * and optional helper text below. The accessible name comes from the Toggle's `label`. The visible label also activates the control.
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
      <Box xcss={toggleRowStyles.root}>
        <Inline space="space.100" alignBlock="center">
          <Box xcss={toggleRowStyles.switch}>
            <Toggle
              id={id}
              descriptionId={helper ? id + '-helper' : undefined}
              isChecked={isChecked}
              isDisabled={isDisabled}
              onChange={(event) => onChange(event.target.checked)}
            />
          </Box>
          <Label id={id + '-toggle-label'} htmlFor={id}>
            <Text>{label}</Text>
          </Label>
        </Inline>
      </Box>
      {helper ? (
        <Box id={id + '-helper'}>
          <HelperMessage>{helper}</HelperMessage>
        </Box>
      ) : null}
    </Stack>
  );
}

export function RadioField({
  label,
  ...props
}: { label: string } & Pick<ComponentProps<typeof RadioGroup>, 'options' | 'value' | 'onChange'>) {
  const id = useId();
  return (
    <Stack space="space.050">
      <Box as="span" id={id}>
        <Text as="span" size="small" weight="bold" color="color.text.subtle">
          {label}
        </Text>
      </Box>
      <RadioGroup {...props} labelId={id} />
    </Stack>
  );
}

const detailsStyles = cssMap({
  root: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, auto) minmax(0, 1fr)',
    rowGap: token('space.100'),
    columnGap: token('space.150'),
    margin: token('space.0'),
    padding: token('space.0'),
    maxWidth: '35rem',
  },
});
const detailTermStyles = cssMap({
  root: { margin: token('space.0'), minWidth: '0', overflowWrap: 'anywhere' },
});
const detailValueStyles = cssMap({
  root: { margin: token('space.0'), overflowWrap: 'anywhere', minWidth: '0' },
});

/** Definition list (ADS Grid of term / value pairs, no nested cards). */
export function Details({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <Box as="dl" data-ar-details="" xcss={detailsStyles.root}>
      {rows.map(([term, value]) => (
        <DetailsRow key={term} term={term} value={value} />
      ))}
    </Box>
  );
}

function DetailsRow({ term, value }: { term: string; value: ReactNode }) {
  return (
    <>
      <Box as="dt" xcss={detailTermStyles.root}>
        <Text color="color.text.subtle">{term}</Text>
      </Box>
      <Box as="dd" xcss={detailValueStyles.root}>
        {value}
      </Box>
    </>
  );
}

/** Toolbar row above tables: search, filters, actions. Wraps on narrow screens. */
export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <Inline space="space.150" alignBlock="end" shouldWrap>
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

export function FilterSelect<T extends { label: string; value: string | number }>({
  label,
  options,
  value,
  onChange,
  size = 'medium',
  inputId,
  externalLabel = false,
  isDisabled,
}: {
  label: string;
  options: T[];
  value: T | null | undefined;
  onChange: (option: T | null) => void;
  size?: FilterSize;
  inputId?: string;
  externalLabel?: boolean;
  isDisabled?: boolean;
}) {
  const generated = useId();
  const id = inputId ?? generated;
  return (
    <FilterControl size={size}>
      <Stack space="space.050">
        {!externalLabel && <Label htmlFor={id}>{label}</Label>}
        <OptionPicker<T>
          aria-label={label}
          inputId={id}
          isDisabled={isDisabled}

          options={options}
          value={value ?? null}
          onChange={(option) => onChange((option as T | null) ?? null)}
        />
      </Stack>
    </FilterControl>
  );
}

/** Discovery-colored lozenge marking a feature that needs the Advanced plan. */
export function AdvancedBadge() {
  return <Pill tone="discovery">{t('planGate.badge')}</Pill>;
}

const planNoteStyles = cssMap({
  root: {
    paddingBlock: token('space.100'),
    paddingInline: token('space.150'),
    borderWidth: token('border.width'),
    borderStyle: 'dashed',
    borderColor: token('color.border'),
    borderRadius: token('radius.large'),
  },
});

/**
 * One quiet line for a locked feature: lock icon, Advanced badge, the benefit and the admin hint.
 * Use alone when there is nothing meaningful to preview.
 */
export function PlanNote({ benefit }: { benefit: string }) {
  return (
    <Box xcss={planNoteStyles.root} role="note">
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

const planSampleStyles = cssMap({ root: { position: 'relative' } });
const planCaptionStyles = cssMap({
  root: {
    position: 'absolute',
    insetBlockStart: token('space.0'),
    insetInlineEnd: token('space.0'),
  },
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
        <Box xcss={planSampleStyles.root}>
          {/* Layout glue (styles.css): fixed-height, faded, non-interactive preview. */}
          <div className="plan-gate-preview" aria-hidden="true">
            {children}
          </div>
          <Box as="span" xcss={planCaptionStyles.root} aria-hidden="true">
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
