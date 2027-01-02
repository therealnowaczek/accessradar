import { cssMap as compiledCssMap } from '@compiled/react';
import { Box } from '@atlaskit/primitives/compiled/box';
import { cssMap } from '@atlaskit/css';
import { token } from '@atlaskit/tokens';
import { t, type MessageKey } from './i18n';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Label } from '@atlaskit/form';
import EmptyState from '@atlaskit/empty-state';
import CrossIcon from '@atlaskit/icon/core/cross';
import IconButton from '@atlaskit/button/icon/button';
import MoreIcon from '@atlaskit/icon/core/show-more-horizontal';
import DropdownMenu, { DropdownItem, DropdownItemGroup } from '@atlaskit/dropdown-menu';
import Avatar from '@atlaskit/avatar';
import Button from '@atlaskit/button/default/button';
import { Code } from '@atlaskit/code';
import { IconTile } from '@atlaskit/icon';
import GlobeIcon from '@atlaskit/icon/core/globe';
import PeopleGroupIcon from '@atlaskit/icon/core/people-group';
import QuestionCircleIcon from '@atlaskit/icon/core/question-circle';
import SearchIcon from '@atlaskit/icon/core/search';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import Tooltip from '@atlaskit/tooltip';
import type { Coverage, Limitations, Reason, Snapshot, SubjectView } from './api';
import { formatLocal, permissionLabel } from './format';
import {
  DividedList,
  DividedListItem,
  FilterControl,
  FilterSelect,
  LinkButton,
  PathList,
  Pill,
  SectionHeader,
  Subtle,
} from './ui';
import { trServer } from './i18n/server';

const personNameStyles = cssMap({ root: { minWidth: '0' } });
const searchIconStyles = cssMap({ root: { display: 'flex', paddingInline: token('space.100') } });
const sectionStyles = compiledCssMap({
  root: {
    paddingBlockStart: token('space.300'),
    borderBlockStartWidth: token('border.width'),
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: token('color.border'),
    // The page/drawer header already draws a separator; the first section must not stack a second one.
    '&:first-child': { paddingBlockStart: token('space.0'), borderBlockStartStyle: 'none' },
  },
});
/**
 * Bordered section card (R-8.1b, v2.0): 1px color.border, radius.large, raised surface, 16px padding.
 * Replaces the flat top-separator section on Overview.
 */
const sectionCardStyles = cssMap({
  root: {
    padding: token('space.200'),
    borderWidth: token('border.width'),
    borderStyle: 'solid',
    borderColor: token('color.border'),
    borderRadius: token('radius.large'),
    backgroundColor: token('elevation.surface.raised'),
    minWidth: '0',
    height: '100%',
  },
});
const hashStyles = cssMap({
  root: {
    display: 'inline-block',
    maxWidth: '100%',
    wordBreak: 'break-all',
    paddingInlineEnd: token('space.075'),
  },
});

export function SubjectCell({
  subject,
  compact = false,
  onSelect,
  entityId,
  current,
}: {
  entityId?: string;
  current?: boolean;
  subject: SubjectView;
  compact?: boolean;
  /** Makes the name an ADS link button (e.g. open the person or group). */
  onSelect?: () => void;
}) {
  const app = subject.type === 'user' && subject.accountType !== 'atlassian';
  return (
    <Inline as="span" space="space.100" alignBlock="center">
      {subject.type === 'user' ? (
        <Avatar size="small" name={subject.name} />
      ) : (
        <IconTile
          icon={
            subject.type === 'group'
              ? PeopleGroupIcon
              : subject.type === 'anonymous'
                ? GlobeIcon
                : QuestionCircleIcon
          }
          label=""
          size="small"
          appearance={
            subject.type === 'group' ? 'gray' : subject.type === 'anonymous' ? 'red' : 'purple'
          }
        />
      )}
      <Box as="span" xcss={personNameStyles.root}>
        <Inline as="span" space="space.075" alignBlock="center" shouldWrap>
          {onSelect ? (
            <LinkButton entityId={entityId} current={current} onClick={onSelect}>
              {subject.name}
            </LinkButton>
          ) : (
            <Text>{subject.name}</Text>
          )}
          {subject.type === 'user' && subject.active === false ? (
            <Pill tone="danger">{t('components.inactive')}</Pill>
          ) : null}
          {app ? <Pill>{t('components.app')}</Pill> : null}
          {subject.type === 'anonymous' ? (
            <Pill tone="danger">{t('components.anonymous')}</Pill>
          ) : null}
          {subject.type === 'group' ? (
            <Pill tone="warning">{t('components.membersUnknown')}</Pill>
          ) : null}
          {subject.type === 'conditional' ? (
            <Pill tone="discovery">{t('components.workItemDependent')}</Pill>
          ) : null}
        </Inline>
        {!compact && subject.type === 'group' ? (
          <Text as="p" size="small" color="color.text.subtle">
            {t('components.groupMembersCouldNotBeRead')}
          </Text>
        ) : null}
      </Box>
    </Inline>
  );
}

const VIA_TONE: Record<string, 'info' | 'discovery' | 'neutral' | 'warning' | 'success'> = {
  role: 'info',
  group: 'discovery',
  app: 'warning',
  direct: 'neutral',
  lead: 'success',
  scheme: 'neutral',
};

/** Path chips: how the access is granted (role, group, application, named user, lead). */
export function ViaChips({ reasons }: { reasons: Reason[] }) {
  const seen = new Map<string, Reason['via']>();
  for (const r of reasons) seen.set(`${r.via.kind}:${r.via.label}`, r.via);
  return (
    <Inline as="span" space="space.050" shouldWrap>
      {[...seen.values()].map((via) => (
        <Pill key={`${via.kind}:${via.label}`} tone={VIA_TONE[via.kind] ?? 'neutral'}>
          {trServer(via.label)}
        </Pill>
      ))}
    </Inline>
  );
}

/** The "why" for each permission: one line per path, innermost first. */
export function ReasonList({
  perms,
  keyPermissions,
}: {
  perms: Record<string, Reason[] | string[]>;
  keyPermissions?: string[];
}) {
  const keys = Object.keys(perms).sort((a, b) => {
    const ka = keyPermissions?.includes(a) ? 0 : 1;
    const kb = keyPermissions?.includes(b) ? 0 : 1;
    return ka - kb || permissionLabel(a).localeCompare(permissionLabel(b));
  });
  return (
    <DividedList>
      {keys.map((perm) => (
        <DividedListItem key={perm} loose>
          <Inline space="space.075" alignBlock="center" shouldWrap>
            <Text weight="bold">{permissionLabel(perm)}</Text>
            {keyPermissions?.includes(perm) ? <Pill tone="info">{t('components.key')}</Pill> : null}
          </Inline>
          <PathList paths={perms[perm].map((r) => (typeof r === 'string' ? r : r.text))} />
        </DividedListItem>
      ))}
    </DividedList>
  );
}

const SNAPSHOT_TONE: Record<
  Snapshot['status'],
  'success' | 'warning' | 'info' | 'neutral' | 'danger'
> = {
  complete: 'success',
  partial: 'warning',
  running: 'info',
  queued: 'neutral',
  failed: 'danger',
};

const snapshotStatusLabel = (status: Snapshot['status']): string => {
  switch (status) {
    case 'complete':
      return t('components.statusComplete');
    case 'partial':
      return t('components.statusPartial');
    case 'running':
      return t('components.statusRunning');
    case 'queued':
      return t('components.statusQueued');
    case 'failed':
      return t('components.statusFailed');
    default:
      return status;
  }
};

export function SnapshotLozenge({ status }: { status: Snapshot['status'] }) {
  return <Pill tone={SNAPSHOT_TONE[status] ?? 'neutral'}>{snapshotStatusLabel(status)}</Pill>;
}

type Option = { label: string; value: number };

export function snapshotLabel(s: Pick<Snapshot, 'seq' | 'startedAt' | 'status'>) {
  return t(
    s.status === 'partial' ? 'components.snapshotLabelPartial' : 'components.snapshotLabel',
    {
      seq: s.seq,
      when: formatLocal(s.startedAt),
    },
  );
}

/** Picks one committed snapshot; null = latest. */
export function SnapshotPicker({
  snapshots,
  value,
  onChange,
  label = t('alerts.snapshot'),
  allowLatest = true,
  size = 'wide',
  inputId,
}: {
  snapshots: Snapshot[];
  value: number | null;
  onChange: (seq: number | null) => void;
  label?: string;
  allowLatest?: boolean;
  size?: 'medium' | 'wide' | 'fill';
  inputId?: string;
}) {
  const committed = snapshots.filter((s) => s.status === 'complete' || s.status === 'partial');
  const options: Option[] = [
    {
      label: allowLatest ? t('components.latestSnapshot') : t('components.previousSnapshot'),
      value: 0,
    },
    ...committed.map((s) => ({ label: snapshotLabel(s), value: s.seq })),
  ];
  const selected = options.find((o) => o.value === (value ?? 0)) ?? null;
  return (
    <FilterSelect<Option>
      label={label}
      inputId={inputId}
      externalLabel={!!inputId}
      options={options}
      value={selected}
      onChange={(o) => onChange(o && o.value ? o.value : null)}
      size={size}
    />
  );
}

export function SearchField({
  inputRef,
  value,
  onChange,
  label,
}: {
  inputRef?: { current: HTMLInputElement | null };
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const id = useId();
  const localRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? localRef;
  return (
    <FilterControl>
      <Stack space="space.050">
        <Label htmlFor={id}>{label}</Label>
        <Textfield
          id={id}
          ref={field}
          elemAfterInput={
            value ? (
              <IconButton
                label={t('table.search.clear')}
                icon={CrossIcon}
                appearance="subtle"
                spacing="compact"
                onClick={() => {
                  field.current?.focus();
                  onChange('');
                }}
              />
            ) : undefined
          }
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && value) {
              event.preventDefault();
              event.stopPropagation();
              onChange('');
            }
          }}
          value={value}
          isCompact
          elemBeforeInput={
            <Box xcss={searchIconStyles.root}>
              <SearchIcon label="" size="small" color="currentColor" />
            </Box>
          }
          onChange={(e) => onChange((e.target as HTMLInputElement).value)}
        />
      </Stack>
    </FilterControl>
  );
}

/** Keep the surrounding controls in place, including the selected snapshot. */
export function NoFilterResults({
  onClear,
  headingLevel = 2,
}: {
  onClear: () => void;
  headingLevel?: 2 | 3;
}) {
  return (
    <EmptyState
      headingLevel={headingLevel}
      headingSize="xsmall"
      header={t('queue.none')}
      description={t('queue.explain')}
      primaryAction={
        <Button
          onClick={(event) => {
            const anchor = event.currentTarget.closest('section, [role=tabpanel], main');
            const control =
              anchor?.querySelector<HTMLInputElement>(
                '.filter-control input:not([role=combobox]):not([type=hidden])',
              ) ??
              anchor?.querySelector<HTMLInputElement>('.filter-control input:not([type=hidden])');
            onClear();
            requestAnimationFrame(() => control?.focus());
          }}
        >
          {t('table.filter.clear')}
        </Button>
      }
    />
  );
}
export { ExportMenu } from './ExportMenu';

const COVERAGE_AREAS = new Set([
  'application-roles',
  'conditional-grants',
  'global-access',
  'global-permissions',
  'group-members',
  'groups',
  'project-scheme',
  'projects',
  'role-actors',
  'schemes',
  'team-managed',
  'users',
]);
const COVERAGE_STATUSES = new Set(['unreadable', 'partial', 'impersonated', 'carried', 'info']);

function coverageAreaLabel(area: string): string {
  return COVERAGE_AREAS.has(area)
    ? t(`coverage.area.${area}` as MessageKey)
    : area.replace(/-/g, ' ');
}

function coverageStatusLabel(status: string): string {
  return COVERAGE_STATUSES.has(status) ? t(`coverage.status.${status}` as MessageKey) : status;
}

const COVERAGE_TONE: Record<string, 'warning' | 'neutral' | 'info' | 'danger'> = {
  unreadable: 'danger',
  partial: 'warning',
  impersonated: 'info',
  carried: 'warning',
  info: 'neutral',
};

/** "What we could not see" – shown wherever data is used, never hidden. */
export function CoverageList({ coverage }: { coverage: Coverage[] }) {
  if (!coverage.length)
    return <Subtle block>{t('components.everythingAccessradarReadsWasReadable')}</Subtle>;
  return (
    <DividedList>
      {coverage.map((c, i) => (
        <DividedListItem key={`${c.area}-${c.target}-${i}`}>
          <Pill tone={COVERAGE_TONE[c.status] ?? 'neutral'}>{coverageStatusLabel(c.status)}</Pill>
          <Text>
            <Text weight="bold">{coverageAreaLabel(c.area)}</Text>
            {c.target !== 'all' ? ` · ${c.target}` : ''}
            <Text color="color.text.subtle"> — {trServer(c.reason)}</Text>
          </Text>
        </DividedListItem>
      ))}
    </DividedList>
  );
}

/** Coverage gaps plus fixed method limitations (single source from the resolver). */
export function CoverageLimitations({
  coverage,
  limitations,
}: {
  coverage: Coverage[];
  limitations?: Limitations | null;
}) {
  if (!limitations && !coverage.length) return null;
  const completenessParts = t('components.completenessLimitations', {
    label: '{label}',
    version: limitations?.version ?? '',
  }).split('{label}');
  const partial = limitations?.completeness === 'partial' || limitations?.completeness === 'failed';
  return (
    <SectionMessage
      appearance={partial ? 'warning' : 'information'}
      iconLabel={partial ? t('message.warning') : t('message.information')}
      title={t('components.coverageLimitations')}
      headingLevel="h2"
    >
      <Stack space="space.200">
        {limitations ? (
          <Text as="p">
            {completenessParts[0]}
            <Text weight="bold">{trServer(limitations.label)}</Text>
            {completenessParts[1]}
          </Text>
        ) : null}
        <CoverageList coverage={coverage} />
        {limitations?.statements?.length ? (
          <DividedList>
            {limitations.statements.map((s) => (
              <DividedListItem key={s}>
                <Text>{trServer(s)}</Text>
              </DividedListItem>
            ))}
          </DividedList>
        ) : null}
      </Stack>
    </SectionMessage>
  );
}

export function Hash({ value }: { value: string | null | undefined }) {
  if (!value) return <Subtle>—</Subtle>;
  return (
    <Tooltip content={value}>
      <Box as="span" xcss={hashStyles.root}>
        <Code>{value}</Code>
      </Box>
    </Tooltip>
  );
}

export function Section({
  title,
  description,
  action,
  card = false,
  children,
}: {
  /** Omit only when the content brings its own header. */
  title?: string;
  description?: string;
  action?: ReactNode;
  /** Render as a bordered section card (R-8.1b) instead of the flat top-separator section. */
  card?: boolean;
  children: ReactNode;
}) {
  return (
    <Box as="section" xcss={card ? sectionCardStyles.root : sectionStyles.root}>
      <Stack space="space.200">
        {title ? <SectionHeader title={title} description={description} action={action} /> : null}
        {children}
      </Stack>
    </Box>
  );
}

type RowAction = { label: string; onClick: () => void | Promise<void>; disabled?: boolean };
export function RowActions({
  name,
  items,
  onOpen,
}: {
  name: string;
  items: RowAction[];
  onOpen?: (trigger: HTMLElement) => void;
}) {
  const [open, setOpen] = useState(false);
  const lock = useRef(false);
  const [pending, setPending] = useState<number | null>(null);
  async function run(item: RowAction, index: number) {
    if (lock.current || item.disabled) return;
    lock.current = true;
    try {
      const result = item.onClick();
      if (result) {
        setPending(index);
        await result;
      }
    } finally {
      lock.current = false;
      setPending(null);
    }
  }
  if (!items.length) return null;
  const label = t('reviewsView.moreActionsFor', { name });
  return (
    <div
      onKeyDownCapture={(event) => {
        // A portal is outside the row’s tab order. Close it before focus leaves the menu.
        if (
          event.key === 'Tab' &&
          event.target instanceof Element &&
          event.target.closest('[role="menu"]')
        ) {
          event.preventDefault();
          setOpen(false);
        }
      }}
    >
      {/* eslint-disable-next-line @atlaskit/design-system/use-should-render-to-parent -- DropdownMenu 21 deprecates this prop. Controlled Tab dismissal above preserves trigger focus without shrinking the popup to icon width. */}
      <DropdownMenu
        onOpenChange={({ isOpen, event }) => {
          setOpen(isOpen);
          if (isOpen && event?.currentTarget instanceof HTMLElement) onOpen?.(event.currentTarget);
        }}
        placement="bottom-end"
        isOpen={open}
        trigger={({ triggerRef, ...props }) => (
          <IconButton
            {...props}
            ref={triggerRef}
            appearance="subtle"
            spacing="compact"
            label={label}
            icon={MoreIcon}
            isLoading={pending !== null}
            isDisabled={pending !== null || items.every((item) => item.disabled)}
            aria-busy={pending !== null}
          />
        )}
      >
        <DropdownItemGroup>
          {items.map((item, index) => (
            <DropdownItem
              key={item.label}
              isDisabled={item.disabled || pending !== null}
              onClick={() => void run(item, index)}
            >
              {item.label}
            </DropdownItem>
          ))}
        </DropdownItemGroup>
      </DropdownMenu>
    </div>
  );
}

/** One line under the Recheck pill: what was decided and what the access is now. */
export function recheckDetail(
  decision: 'keep' | 'revoke' | 'exception' | null,
  permissions: string[],
): string {
  const was =
    decision === 'revoke'
      ? t('projectReview.revoke')
      : decision === 'exception'
        ? t('reviews.exception2')
        : t('projectReview.keep');
  return permissions.length
    ? t('reviews.recheckDetail', {
        decision: was,
        access: permissions.map(permissionLabel).join(', '),
      })
    : t('reviews.recheckDetailPath', { decision: was });
}
