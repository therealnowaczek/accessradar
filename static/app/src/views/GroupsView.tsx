import { useDetailRetry } from '../useDetailRetry';
import { ProgressButton } from '../ProgressButton';
import { t } from '../i18n';
import { useMemo, useState, useEffect, useRef } from 'react';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import DynamicTable, { ListPager } from '../Table';
import {
  call,
  errorText,
  type GroupDetail,
  type GroupRow,
  type SettingsView,
  type WeeklyDigest,
  type WithSnapshot,
} from '../api';
import { useToast } from '../Toast';
import { TrackedGroupChanges, trackedChangeLines } from './TrackedGroups';
import {
  NoFilterResults,
  ReasonList,
  SearchField,
  Section,
  SnapshotPicker,
  SubjectCell,
} from '../components';
import { useCall } from '../data';
import { DrawerBody } from '../Drawer';
import { useInspection } from '../Inspection';
import { permissionLabel } from '../format';
import { navItem } from '../routes';
import { NoSnapshot, PartialBanner, useApp, useSnapshots } from '../shared';
import {
  ErrorState,
  FilterBar,
  FilterSelect,
  LinkButton,
  PageFrame,
  PageHeader,
  Pill,
  DividedListItem,
  DividedList,
  staleNotice,
} from '../ui';
import { FilterBarPhantom, LinesPhantom, Phantom, SkeletonRoot } from '../skeletons';
import { SkeletonTable } from '../skeletonTable';

type Opt = { label: string; value: string };
const FILTERS: Opt[] = [
  {
    get label() {
      return t('groups.allGroups');
    },
    value: 'all',
  },
  {
    get label() {
      return t('groups.usedInSpaces');
    },
    value: 'used',
  },
  {
    get label() {
      return t('groups.adminAccess');
    },
    value: 'admin',
  },
  {
    get label() {
      return t('groups.applicationAccess');
    },
    value: 'app-access',
  },
  {
    get label() {
      return t('groups.largeGroups');
    },
    value: 'large',
  },
  {
    get label() {
      return t('groups.membersNotRead');
    },
    value: 'unread',
  },
  {
    get label() {
      return t('groups.trackedFilter');
    },
    value: 'tracked',
  },
];

const ACCESS_LABEL: Record<string, string> = {
  get admin() {
    return t('people.jiraAdmin');
  },
  get 'site-admin'() {
    return t('groups.siteAdmin');
  },
  get user() {
    return t('groups.productUser');
  },
};

export function GroupsView() {
  const { params, go, status } = useApp();
  const meta = navItem('explore-groups');
  const [seq, setSeq] = useState<number | null>(params.seq ? Number(params.seq) : null);
  const snaps = useSnapshots();
  const latest = status.data?.latest?.seq ?? 0;
  const list = useCall<WithSnapshot<GroupRow[]>>('exploreGroups', { seq, latest });
  const settings = useCall<SettingsView>('getSettings');
  const digest = useCall<{ digest: WeeklyDigest | null }>('getWeeklyDigest');
  const large = settings.data?.settings.largeGroupThreshold ?? 50;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(params.filter ?? 'all');
  const inspection = useInspection();

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list.data?.data ?? []).filter(
      (g) =>
        (!q || g.name.toLowerCase().includes(q)) &&
        (filter === 'all' ||
          (filter === 'used' && g.projects > 0) ||
          (filter === 'admin' && g.access.some((a) => a !== 'user')) ||
          (filter === 'app-access' && g.applications.length > 0) ||
          (filter === 'large' && (g.members ?? 0) >= large) ||
          (filter === 'unread' && g.membersStatus !== 'collected') ||
          (filter === 'tracked' && g.tracked)),
    );
  }, [list.data, query, filter, large]);

  const open = (g: GroupRow) =>
    inspection.show({
      key: g.id,
      title: g.name,
      description: t('groups.group'),
      content: (
        <GroupDrawer
          groupId={g.id}
          seq={list.data?.snapshot?.seq ?? seq}
          tracked={Boolean(g.tracked)}
          digest={digest.data?.digest ?? null}
          onTracked={list.reload}
        />
      ),
    });

  const opened = useRef(false);
  useEffect(() => {
    if (!params.groupId || opened.current) return;
    const target = list.data?.data?.find((g) => g.id === params.groupId);
    if (target) {
      opened.current = true;
      open(target);
    }
  }, [params.groupId, list.data]);
  const snapshot = list.data?.snapshot ?? null;
  return (
    <PageFrame
      notice={staleNotice(list)}
      header={<PageHeader title={meta.title} description={meta.description} />}
    >
      {inspection.render(
        <Stack space="space.300">
          {list.error && !list.data ? (
            <ErrorState
              title={t('groups.groupsUnavailable')}
              message={list.error}
              retry={list.reload}
            />
          ) : !list.data ? (
            <SkeletonRoot>
              <FilterBarPhantom controls={3} />
              <SkeletonTable
                columns={[
                  t('groups.group'),
                  t('groups.members'),
                  t('groups.access'),
                  t('groups.spacesReached'),
                  t('groups.directGrants'),
                ]}
              />
            </SkeletonRoot>
          ) : !snapshot ? (
            <NoSnapshot what={t('groups.whereEachGroupReaches')} />
          ) : (
            <>
              <PartialBanner
                snapshot={snapshot}
                onDetails={() => go('snapshots', { seq: String(snapshot.seq) })}
              />
              {digest.data?.digest?.trackedGroups?.tracked ? (
                <Section
                  title={t('groups.trackedTitle')}
                  description={t('groups.trackedDescription')}
                >
                  <TrackedGroupChanges summary={digest.data.digest.trackedGroups} />
                </Section>
              ) : null}
              <FilterBar>
                <SearchField
                  value={query}
                  onChange={(value) => {
                    inspection.dismiss();
                    setQuery(value);
                  }}
                  label={t('groups.searchGroups')}
                />
                <FilterSelect<Opt>
                  label={t('groups.filterGroups')}
                  options={FILTERS}
                  value={FILTERS.find((f) => f.value === filter)}
                  onChange={(o) => {
                    inspection.dismiss();
                    setFilter(o?.value ?? 'all');
                  }}
                />
                <SnapshotPicker
                  snapshots={snaps.data?.snapshots ?? []}
                  value={seq}
                  onChange={(value) => {
                    inspection.dismiss();
                    setSeq(value);
                  }}
                />
              </FilterBar>
              <DynamicTable
                {...inspection.table}
                head={{
                  cells: [
                    { key: 'name', content: t('groups.group'), isSortable: true },
                    { key: 'members', content: t('groups.members'), isSortable: true },
                    { key: 'access', content: t('groups.access') },
                    { key: 'projects', content: t('groups.spacesReached'), isSortable: true },
                    { key: 'grants', content: t('groups.directGrants'), isSortable: true },
                  ],
                }}
                rows={rows.map((g) => ({
                  key: g.id,
                  isHighlighted: inspection.current === g.id,
                  cells: [
                    {
                      key: g.name.toLowerCase(),
                      content: (
                        <Inline as="span" space="space.100" alignBlock="center" shouldWrap>
                          <LinkButton
                            entityId={g.id}
                            current={inspection.current === g.id}
                            onClick={() => open(g)}
                          >
                            {g.name}
                          </LinkButton>
                          {g.tracked ? <Pill tone="info">{t('groups.tracked')}</Pill> : null}
                        </Inline>
                      ),
                    },
                    {
                      key: g.members ?? -1,
                      content:
                        g.membersStatus === 'collected' ? (
                          <Inline as="span" space="space.075" alignBlock="center" shouldWrap>
                            {g.members}
                            {g.inactiveMembers ? (
                              <Text color="color.text.subtle">({g.inactiveMembers} inactive)</Text>
                            ) : null}
                            {(g.members ?? 0) >= large ? (
                              <Pill tone="warning">{t('groups.large')}</Pill>
                            ) : null}
                          </Inline>
                        ) : (
                          <Pill tone="warning">
                            {g.membersStatus === 'not-collected'
                              ? t('groups.notReadNotUsed')
                              : t('groups.notReadable')}
                          </Pill>
                        ),
                    },
                    {
                      key: 'access',
                      content: (
                        <Inline as="span" space="space.050" shouldWrap>
                          {g.access
                            .filter((a) => a !== 'user')
                            .map((a) => (
                              <Pill key={a} tone="danger">
                                {ACCESS_LABEL[a] ?? a}
                              </Pill>
                            ))}
                          {g.applications.map((a) => (
                            <Pill key={a} tone="info">
                              {a}
                            </Pill>
                          ))}
                        </Inline>
                      ),
                    },
                    { key: g.projects, content: g.projects },
                    { key: g.grants, content: g.grants },
                  ],
                }))}
                rowsPerPage={25}
                defaultPage={1}
                defaultSortKey="name"
                defaultSortOrder="ASC"
                emptyView={
                  query.trim() || filter !== 'all' ? (
                    <NoFilterResults
                      onClear={() => {
                        setQuery('');
                        setFilter('all');
                      }}
                    />
                  ) : (
                    <Text as="p" color="color.text.subtle">
                      {t('groups.noGroupsMatch')}
                    </Text>
                  )
                }
              />
            </>
          )}
        </Stack>,
        (key) => {
          const row = rows.find((g) => g.id === key);
          if (row) open(row);
        },
      )}
    </PageFrame>
  );
}

function GroupDrawer({
  groupId,
  seq,
  tracked,
  digest,
  onTracked,
}: {
  groupId: string;
  seq: number | null;
  tracked: boolean;
  digest: WeeklyDigest | null;
  onTracked: () => Promise<boolean>;
}) {
  const { go } = useApp();
  const toast = useToast();
  const [isTracked, setIsTracked] = useState(tracked);
  const [busy, setBusy] = useState(false);
  const toggle = async (next: boolean, name: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await call<{ tracked: boolean }>('setGroupTracked', { groupId, tracked: next });
      if (saved.tracked !== next) throw new Error(t('errors.save'));
      setIsTracked(saved.tracked);
      toast.success(t(next ? 'groups.trackedToast' : 'groups.untrackedToast', { name }));
      void onTracked();
    } catch (e) {
      toast.error(t('groups.trackingNotSaved'), errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const change = digest?.trackedGroups?.changes.find((c) => c.groupId === groupId);
  const r = useCall<WithSnapshot<GroupDetail>>('groupDetail', { groupId, seq });
  const failure = useDetailRetry(r, t('groups.groupUnavailable'));
  const g = r.data?.data;
  if (failure)
    return (
      <DrawerBody>
        <ErrorState {...failure} />
      </DrawerBody>
    );
  if (!g)
    return (
      <DrawerBody>
        {/* The loaded level's own sections with placeholder content (R-10.1). */}
        <SkeletonRoot>
          <Section title={t('groups.tracking')} description={t('groups.trackedHint')}>
            <Phantom width={140} height={32} />
          </Section>
          <Section
            title={t('groups.access')}
            description={t('groups.applicationAndAdministrationAccessFromThis')}
          >
            <Phantom width={160} height={20} radius="full" />
          </Section>
          <Section
            title={t('campaigns.spaces')}
            description={t('groups.whereMembershipOfThisGroupGrants')}
          >
            <LinesPhantom lines={4} />
          </Section>
          <Section title={t('groups.members')}>
            <LinesPhantom lines={4} />
          </Section>
        </SkeletonRoot>
      </DrawerBody>
    );
  return (
    <DrawerBody>
      <Section title={t('groups.tracking')} description={t('groups.trackedHint')}>
        <Stack space="space.100">
          {isTracked && change ? (
            <Stack space="space.050">
              {trackedChangeLines(change).map((l, i) => (
                <Text key={i} color="color.text.subtle">
                  {l}
                </Text>
              ))}
            </Stack>
          ) : null}
          <Inline>
            <ProgressButton
              busy={busy}
              isDisabled={busy}
              onClick={() => void toggle(!isTracked, g.name)}
            >
              {isTracked ? t('groups.untrack') : t('groups.track')}
            </ProgressButton>
          </Inline>
        </Stack>
      </Section>
      <Section
        title={t('groups.access')}
        description={t('groups.applicationAndAdministrationAccessFromThis')}
      >
        {g.access.length || g.applications.length ? (
          <Inline as="span" space="space.050" shouldWrap>
            {g.access.map((a) => (
              <Pill key={a} tone={a === 'user' ? 'neutral' : 'danger'}>
                {ACCESS_LABEL[a] ?? a}
              </Pill>
            ))}
            {g.applications.map((a) => (
              <Pill key={a} tone="info">
                {a}
              </Pill>
            ))}
          </Inline>
        ) : (
          <Text as="p" color="color.text.subtle">
            {t('groups.noApplicationOrAdminAccess')}
          </Text>
        )}
      </Section>
      <Section
        title={t('campaigns.spaces')}
        description={t('groups.whereMembershipOfThisGroupGrants')}
      >
        {g.usage.length ? (
          <DividedList>
            {g.usage.map((u) => (
              <DividedListItem key={u.project.id} loose>
                {/* Inline keeps the link at its own width on the left (a Stack child stretches and centres it). */}
                <Inline>
                  <LinkButton
                    onClick={() =>
                      go('explore-projects', {
                        projectId: u.project.id,
                        ...(seq ? { seq: String(seq) } : {}),
                      })
                    }
                  >
                    {u.project.key} · {u.project.name}
                  </LinkButton>
                </Inline>
                <ReasonList
                  perms={Object.fromEntries(u.permissions.map((p) => [p.permission, p.reasons]))}
                />
              </DividedListItem>
            ))}
          </DividedList>
        ) : (
          <Text as="p" color="color.text.subtle">
            {t('groups.thisGroupGrantsNoSpacePermissions')}
          </Text>
        )}
      </Section>
      {g.schemeGrants.length || g.roles.length ? (
        <Section
          title={t('groups.configuration')}
          description={t('groups.schemeGrantsAndSpaceRoleMemberships')}
        >
          <DividedList>
            {g.schemeGrants.map((s, i) => (
              <DividedListItem key={`s${i}`}>
                {t('groups.schemeGrants', {
                  scheme: s.scheme,
                  permission: permissionLabel(s.permission),
                })}
              </DividedListItem>
            ))}
            {g.roles.map((x) => (
              <DividedListItem key={`r${x.projectId}-${x.roleId}`}>
                {t('groups.roleIn', { role: x.roleName, key: x.project.key })}
              </DividedListItem>
            ))}
          </DividedList>
        </Section>
      ) : null}
      <Section
        title={
          g.membersStatus === 'collected'
            ? t('groups.membersCount', { count: g.members.length })
            : t('groups.members')
        }
        description={
          g.membersStatus === 'collected' ? undefined : t('groups.membersOfThisGroupWereNot')
        }
      >
        {g.membersStatus === 'collected' ? (
          g.members.length ? (
            <GroupMembers key={JSON.stringify([groupId, seq])} members={g.members} seq={seq} />
          ) : (
            <Text as="p" color="color.text.subtle">
              {t('groups.thisGroupHasNoMembers')}
            </Text>
          )
        ) : null}
      </Section>
    </DrawerBody>
  );
}

const MEMBER_PAGE_SIZE = 25;
function GroupMembers({ members, seq }: { members: GroupDetail['members']; seq?: number | null }) {
  const { go } = useApp();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? members.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
      : members;
  }, [members, query]);
  const current = Math.max(1, Math.min(page, Math.ceil(filtered.length / MEMBER_PAGE_SIZE)));
  const start = (current - 1) * MEMBER_PAGE_SIZE;
  const search = (text: string) => {
    setQuery(text);
    setPage(1);
  };
  return (
    <Stack space="space.100">
      {members.length > MEMBER_PAGE_SIZE || query ? (
        <SearchField value={query} onChange={search} label={t('people.searchByNameOrAccountId')} />
      ) : null}
      <ListPager
        label={t('groups.members')}
        current={current}
        size={MEMBER_PAGE_SIZE}
        total={filtered.length}
        move={setPage}
      />
      {filtered.length ? (
        <DividedList>
          {filtered.slice(start, start + MEMBER_PAGE_SIZE).map((m) => (
            <DividedListItem key={m.key}>
              <SubjectCell
                subject={m}
                entityId={m.key}
                compact
                onSelect={() =>
                  go('explore-people', {
                    accountId: m.id,
                    ...(seq ? { seq: String(seq) } : {}),
                  })
                }
              />
            </DividedListItem>
          ))}
        </DividedList>
      ) : (
        <NoFilterResults headingLevel={3} onClear={() => search('')} />
      )}
    </Stack>
  );
}
