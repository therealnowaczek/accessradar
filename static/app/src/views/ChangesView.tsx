import { sourceCatalog, t, type MessageKey } from '../i18n';
import EmptyState from '@atlaskit/empty-state';
import { useMemo, useState } from 'react';
import { Stack, Text } from '@atlaskit/primitives';
import DynamicTable from '../Table';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import type { AccessChange, Changes, FactChange } from '../api';
import {
  NoFilterResults,
  ExportMenu,
  SearchField,
  SnapshotPicker,
  SubjectCell,
} from '../components';
import { useCall } from '../data';
import { downloadCsv, downloadJson, downloadMarkdown, downloadPdf } from '../export/download';
import { changesJson, jsonFileName, serializeJson } from '../export/json';
import { changesCsv, changesFileName, changesMarkdown, changesPdf } from '../export/evidence';
import { permissionLabel } from '../format';
import { navItem } from '../routes';
import { exportContext, logExport, NoSnapshot, useApp, useExporter, useSnapshots } from '../shared';
import {
  ErrorState,
  FilterBar,
  FilterSelect,
  PageFrame,
  PageHeader,
  PageScroll,
  PageTabs,
  Pill,
  ToggleField,
  WrapAnywhere,
  PagePinned,
  staleNotice,
  useMaxWidth,
} from '../ui';
import { FilterBarPhantom, Phantom, SkeletonRoot } from '../skeletons';
import { SkeletonTable } from '../skeletonTable';
import { matchTemplate, templateParts, trServer, trPath } from '../i18n/server';

type Opt = { label: string; value: string };
const ALL: Opt = {
  get label() {
    return t('alerts.all');
  },
  value: '',
};

function AccessTable({ rows, empty }: { rows: AccessChange[]; empty: string }) {
  return (
    <DynamicTable
      head={{
        cells: [
          { key: 'project', content: t('campaigns.space'), isSortable: true },
          { key: 'who', content: t('activity.who'), isSortable: true },
          { key: 'perm', content: t('changes.permission'), isSortable: true },
          { key: 'why', content: t('projects.why') },
        ],
      }}
      rows={rows.map((c, i) => ({
        key: `${c.subject.key}-${c.project.id}-${c.permission}-${i}`,
        cells: [
          { key: c.project.key, content: <Text weight="bold">{c.project.key}</Text> },
          {
            key: c.subject.name.toLowerCase(),
            content: <SubjectCell subject={c.subject} compact />,
          },
          { key: c.permission, content: permissionLabel(c.permission) },
          {
            key: 'why',
            content: (
              <WrapAnywhere>
                <Text color="color.text.subtle">
                  {trPath(c.reasons[0])}
                  {c.reasons.length > 1
                    ? ` ${t('changes.moreReasons', { count: c.reasons.length - 1 })}`
                    : ''}
                </Text>
              </WrapAnywhere>
            ),
          },
        ],
      }))}
      rowsPerPage={25}
      defaultPage={1}
      emptyView={
        <Text as="p" color="color.text.subtle">
          {empty}
        </Text>
      }
    />
  );
}

/** Labels built by the resolver (membership, role actor, grant) are translated; names stay as they are. */
function factLabel(f: FactChange): string {
  const hops = (text: string) =>
    text
      .split(' → ')
      .map((hop) => trServer(hop))
      .join(' → ');
  const pair = (key: 'changesFact.in' | 'changesFact.as') => {
    const values = matchTemplate(templateParts(sourceCatalog[key]) ?? [], f.label);
    return values ? t(key, { 0: hops(values[0]!), 1: values[1]! }) : f.label;
  };
  if (f.kind === 'group_member') return pair('changesFact.in');
  if (f.kind === 'role_actor') return pair('changesFact.as');
  if (f.kind === 'grant') return hops(f.label);
  return f.label;
}

const CHANGE_TONE = { added: 'success', removed: 'danger', changed: 'warning' } as const;

function FactTable({ rows }: { rows: FactChange[] }) {
  return (
    <DynamicTable
      head={{
        cells: [
          { key: 'change', content: t('changes.change'), isSortable: true },
          { key: 'cat', content: t('changes.area'), isSortable: true },
          { key: 'what', content: t('activity.what') },
          { key: 'detail', content: t('activity.detail') },
        ],
      }}
      rows={rows.map((f, i) => ({
        key: `${f.kind}-${i}`,
        cells: [
          {
            key: f.change,
            content: (
              <Pill tone={CHANGE_TONE[f.change]}>
                {t(`changes.kind.${f.change}` as MessageKey)}
              </Pill>
            ),
          },
          { key: f.category, content: t(`changes.category.${f.category}` as MessageKey) },
          { key: 'what', content: factLabel(f) },
          {
            key: 'detail',
            content: (
              <WrapAnywhere>
                <Text color="color.text.subtle">{trServer(f.detail)}</Text>
              </WrapAnywhere>
            ),
          },
        ],
      }))}
      rowsPerPage={25}
      defaultPage={1}
      emptyView={
        <Text as="p" color="color.text.subtle">
          {t('changes.noConfigurationChangesMatch')}
        </Text>
      }
    />
  );
}

export function ChangesView() {
  const { siteUrl, status } = useApp();
  const meta = navItem('changes');
  const snaps = useSnapshots();
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const [category, setCategory] = useState(0);
  const narrow = useMaxWidth(900);
  const [all, setAll] = useState(false);
  const latest = status.data?.latest?.seq ?? 0;
  const r = useCall<Changes>('getChanges', { a, b, allPermissions: all, latest });
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [group, setGroup] = useState('');
  const [perm, setPerm] = useState('');
  const { run: exporter, busy: exporting } = useExporter();
  const d = r.data;
  const tabbed = Boolean(d?.a && d?.b);
  // While loading, two or more snapshots mean the page will open with tabs: mirror that.
  const tabbedSkeleton = !d && !r.error && (snaps.data?.snapshots.length ?? 0) >= 2;

  const options = useMemo(() => {
    const projects = new Map<string, string>();
    const perms = new Set<string>();
    const groups = new Set<string>();
    for (const c of [...(d?.granted ?? []), ...(d?.revoked ?? [])]) {
      projects.set(c.project.id, c.project.key);
      perms.add(c.permission);
      for (const reason of c.reasons)
        for (const m of reason.matchAll(/group “([^”]+)”/g)) groups.add(m[1]);
    }
    return {
      projects: [
        ALL,
        ...[...projects]
          .map(([value, label]) => ({ value, label }))
          .sort((x, y) => x.label.localeCompare(y.label)),
      ],
      perms: [ALL, ...[...perms].sort().map((value) => ({ value, label: permissionLabel(value) }))],
      groups: [ALL, ...[...groups].sort().map((value) => ({ value, label: value }))],
    };
  }, [d]);

  const match = (c: AccessChange) =>
    (!project || c.project.id === project) &&
    (!perm || c.permission === perm) &&
    (!group || c.reasons.some((x) => x.includes(`group “${group}”`))) &&
    (!query.trim() ||
      `${c.subject.name} ${c.project.key} ${c.reasons.join(' ')}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()));
  const granted = (d?.granted ?? []).filter(match);
  const revoked = (d?.revoked ?? []).filter(match);
  // Configuration tabs (Groups, Schemes & roles, People) only offer search: the Space, Group
  // and Permission filters belong to the access tabs and are hidden (and not applied) there.
  const facts = (d?.facts ?? []).filter(
    (f) =>
      !query.trim() || `${f.label} ${f.detail}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const filtered: Changes | undefined = d ? { ...d, granted, revoked, facts } : undefined;

  const header = (
    <PageHeader
      flush={tabbed || tabbedSkeleton}
      title={meta.title}
      description={meta.description}
      actions={
        <ExportMenu
          isLoading={exporting}
          isDisabled={!d?.a || !d?.b}
          onCsv={() =>
            void exporter(t('activity.exportChangesCsv'), () => {
              downloadCsv(
                changesFileName(filtered!, 'csv'),
                changesCsv(filtered!, exportContext(siteUrl)),
              );
              logExport('changes-csv', `#${d!.a!.seq}-#${d!.b!.seq}`);
            })
          }
          onPdf={() =>
            void exporter(t('activity.exportChangesPdf'), async () => {
              downloadPdf(
                changesFileName(filtered!, 'pdf'),
                await changesPdf(filtered!, exportContext(siteUrl)),
              );
              logExport('changes-pdf', `#${d!.a!.seq}-#${d!.b!.seq}`);
            })
          }
          onMarkdown={() =>
            void exporter(t('exportLabel.changesMarkdown'), () => {
              downloadMarkdown(
                changesFileName(filtered!, 'md'),
                changesMarkdown(filtered!, exportContext(siteUrl)),
              );
              logExport('changes-md', `#${d!.a!.seq}-#${d!.b!.seq}`);
            })
          }
          onJson={() =>
            void exporter(t('exportLabel.changesJson'), () => {
              downloadJson(
                jsonFileName(changesFileName(filtered!, 'json')),
                serializeJson(changesJson(filtered!, exportContext(siteUrl))),
              );
              logExport('changes-json', `#${d!.a!.seq}-#${d!.b!.seq}`);
            })
          }
        />
      }
    />
  );
  const list = snaps.data?.snapshots ?? [];

  const pickers = (
    <FilterBar>
      <SnapshotPicker
        snapshots={list}
        value={a}
        onChange={setA}
        label={t('changes.from')}
        allowLatest={false}
        size="medium"
      />
      <SnapshotPicker
        snapshots={list}
        value={b}
        onChange={setB}
        label={t('changes.to')}
        size="medium"
      />
      <ToggleField label={t('changes.showAllPermissions')} isChecked={all} onChange={setAll} />
    </FilterBar>
  );

  const tabs = [
    t('changes.granted'),
    t('changes.revoked'),
    t('changes.groups'),
    t('changes.schemesRoles'),
    t('changes.people'),
  ];
  if (tabbedSkeleton) {
    return (
      <PageFrame header={header} fixed>
        {!narrow && (
          <PagePinned>
            {pickers}
            <Phantom width={360} />
          </PagePinned>
        )}
        {narrow ? (
          <PageScroll>
            <PagePinned>
              {pickers}
              <Phantom width={200} />
            </PagePinned>
            <Phantom width={200} />{' '}
            <SkeletonRoot>
              <FilterBarPhantom controls={4} />
              <SkeletonTable
                columns={[
                  t('campaigns.space'),
                  t('activity.who'),
                  t('changes.permission'),
                  t('projects.why'),
                ]}
              />
            </SkeletonRoot>
          </PageScroll>
        ) : (
          <PageTabs label={t('changes.category')}>
            <Tabs id="changes-tabs">
              <TabList>
                {tabs.map((label) => (
                  <Tab key={label}>{label}</Tab>
                ))}
              </TabList>
              <TabPanel>
                <PageScroll>
                  {' '}
                  <SkeletonRoot>
                    <FilterBarPhantom controls={4} />
                    <SkeletonTable
                      columns={[
                        t('campaigns.space'),
                        t('activity.who'),
                        t('changes.permission'),
                        t('projects.why'),
                      ]}
                    />
                  </SkeletonRoot>
                </PageScroll>
              </TabPanel>
            </Tabs>
          </PageTabs>
        )}
      </PageFrame>
    );
  }

  if (!tabbed) {
    return (
      <PageFrame notice={staleNotice(r)} header={header}>
        <Stack space="space.300">
          {pickers}
          {r.error && !d ? (
            <ErrorState
              title={t('changes.changesUnavailable')}
              message={r.error}
              retry={r.reload}
            />
          ) : !d ? (
            <SkeletonRoot>
              <SkeletonTable
                columns={[
                  t('campaigns.space'),
                  t('activity.who'),
                  t('changes.permission'),
                  t('projects.why'),
                ]}
              />
            </SkeletonRoot>
          ) : !d.b ? (
            <NoSnapshot what={t('changes.whatChanged')} headingSize="xsmall" />
          ) : (
            <EmptyState
              headingLevel={2}
              headingSize="xsmall"
              header={t('changes.oneSnapshotSoFar')}
              description={t('changes.changesCompareTwoSnapshotsSoThe')}
            />
          )}
        </Stack>
      </PageFrame>
    );
  }

  // Search and filters scroll with each tab's content; the snapshot pickers and tab bar stay pinned.
  const filters = (access: boolean) => (
    <FilterBar>
      <SearchField
        value={query}
        onChange={setQuery}
        label={access ? t('changes.searchPeopleSpacesPaths') : t('changes.searchChanges')}
      />
      {(
        (access
          ? [
              [t('campaigns.space'), options.projects, project, setProject],
              [t('groups.group'), options.groups, group, setGroup],
              [t('changes.permission'), options.perms, perm, setPerm],
            ]
          : []) as Array<[string, Opt[], string, (v: string) => void]>
      ).map(([label, opts, value, set]) => (
        <FilterSelect<Opt>
          key={label}
          label={label}
          options={opts}
          // The default "" is the "All" option: a falsy check left the Select blank (E2E 2026-12-27).
          value={opts.find((o) => o.value === value) ?? ALL}
          onChange={(o) => set(o?.value ?? '')}
          size="narrow"
        />
      ))}
    </FilterBar>
  );
  const groupFacts = facts.filter((f) => f.category === 'groups');
  const schemeFacts = facts.filter((f) => f.category === 'schemes' || f.category === 'projects');
  const peopleFacts = facts.filter((f) => f.category === 'people');

  const counts = [
    granted.length,
    revoked.length,
    groupFacts.length,
    schemeFacts.length,
    peopleFacts.length,
  ];
  const choices = tabs.map((label, value) => ({
    label: t('changes.tabCount', { label, count: counts[value]! }),
    value,
  }));
  const content = [
    <AccessTable key="granted" rows={granted} empty={t('changes.noAccessWasGranted')} />,
    <AccessTable key="revoked" rows={revoked} empty={t('changes.noAccessWasRevoked')} />,
    <FactTable key="groups" rows={groupFacts} />,
    <FactTable key="schemes" rows={schemeFacts} />,
    <FactTable key="people" rows={peopleFacts} />,
  ];
  const filteredContent = content.map((child, i) => {
    const hasFilters = query.trim() || (i < 2 && (project || group || perm));
    return !counts[i] && hasFilters ? (
      <NoFilterResults
        key={child.key}
        onClear={() => {
          setQuery('');
          if (i < 2) {
            setProject('');
            setGroup('');
            setPerm('');
          }
        }}
      />
    ) : (
      child
    );
  });
  const comparison = (
    <PagePinned>
      {pickers}
      <Text as="p" color="color.text.subtle">
        {t('changes.comparingSnapshots', { a: d!.a!.seq, b: d!.b!.seq })} ·{' '}
        {all
          ? t('changes.allPermissions')
          : t('changes.keyPermissionsList', {
              list: d!.keyPermissions.map(permissionLabel).join(', '),
            })}
      </Text>
    </PagePinned>
  );
  return (
    <PageFrame notice={staleNotice(r)} header={header} fixed>
      {!narrow && comparison}
      {narrow ? (
        <PageScroll>
          {comparison}
          <FilterSelect
            size="fill"
            label={t('changes.category')}
            inputId="access-change-category"
            options={choices}
            value={choices[category]}
            onChange={(choice) => {
              if (choice) setCategory(choice.value);
            }}
          />
          {filters(category < 2)}
          {filteredContent[category]}
        </PageScroll>
      ) : (
        <PageTabs label={t('changes.category')}>
          <Tabs id="changes-tabs" selected={category} onChange={(i) => setCategory(i)}>
            <TabList>
              {choices.map((option) => (
                <Tab key={option.value}>{option.label}</Tab>
              ))}
            </TabList>
            {filteredContent.map((child, i) => (
              <TabPanel key={child.key}>
                <PageScroll>
                  {filters(i < 2)}
                  {child}
                </PageScroll>
              </TabPanel>
            ))}
          </Tabs>
        </PageTabs>
      )}
    </PageFrame>
  );
}
