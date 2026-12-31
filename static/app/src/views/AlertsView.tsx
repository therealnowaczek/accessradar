import Button from '@atlaskit/button/default/button';
import { useResultPages } from '../ResultPages';
import EmptyState from '@atlaskit/empty-state';
import { useState } from 'react';
import { Box, Stack, Text } from '@atlaskit/primitives';
import DynamicTable from '../Table';
import { call, errorText } from '../api';
import { formatLocal, humanizePermissionKeys } from '../format';
import { t } from '../i18n';
import { navItem } from '../routes';
import { useApp } from '../shared';
import { useToast } from '../Toast';
import { DigestCard } from './DigestCard';
import {
  ErrorState,
  FilterBar,
  FilterSelect,
  LinkButton,
  PageFrame,
  PageHeader,
  Pill,
  PlanNote,
  NoWrap,
  staleNotice,
} from '../ui';
import { FilterBarPhantom, SkeletonRoot } from '../skeletons';
import { ActionsHeader, SkeletonTable } from '../skeletonTable';
import { trServer } from '../i18n/server';

type AlertRow = {
  id: number;
  rule: string;
  severity: string;
  title: string;
  body: string | null;
  seq: number | null;
  createdAt: number;
  dismissedAt: number | null;
};

const STATUS_OPTS = [
  {
    get label() {
      return t('alerts.unread');
    },
    value: 'undismissed',
  },
  {
    get label() {
      return t('alerts.dismissed');
    },
    value: 'dismissed',
  },
  {
    get label() {
      return t('alerts.all');
    },
    value: 'all',
  },
];

const RULE_LABEL: Record<string, string> = {
  get 'new-admin'() {
    return t('alerts.ruleNewAdmin');
  },
  get 'new-anonymous-grant'() {
    return t('projects.anonymousAccess');
  },
  get 'inactive-with-access'() {
    return t('people.inactiveWithAccess');
  },
  get 'new-project-admin'() {
    return t('alerts.ruleSpaceAdmin');
  },
  get 'new-app-account-admin'() {
    return t('alerts.ruleAppAccountAdmin');
  },
};

export function AlertsView() {
  const { go, status } = useApp();
  const toast = useToast();
  const meta = navItem('alerts');
  const [busy, setBusy] = useState(false);
  const advanced = status.data?.edition?.features?.changeAlerts;
  const {
    list,
    status: filter,
    setStatus: setFilter,
    region,
    pager,
    focusAfterRead,
  } = useResultPages<AlertRow>(
    status.data && advanced !== false ? 'listAlerts' : null,
    'undismissed',
    busy,
  );

  const header = <PageHeader title={meta.title} description={meta.description} />;

  if (status.data && advanced === false) {
    return (
      <PageFrame header={header}>
        <Stack space="space.300">
          <PlanNote benefit={t('planGate.alerts')} />
          <DigestCard planNote={false} />
        </Stack>
      </PageFrame>
    );
  }

  if (list.error && !list.data)
    return (
      <PageFrame header={header}>
        <ErrorState
          title={t('alerts.alertsUnavailable')}
          message={list.error}
          retry={list.reload}
        />
      </PageFrame>
    );
  if (!list.data)
    return (
      <PageFrame header={header}>
        <SkeletonRoot>
          <FilterBarPhantom controls={1} />
          <SkeletonTable
            columns={[
              t('alerts.severity'),
              t('alerts.rule'),
              t('alerts.alert'),
              t('activity.when'),
              t('alerts.snapshot'),
              <ActionsHeader key="a" />,
            ]}
          />
        </SkeletonRoot>
      </PageFrame>
    );

  const items = list.data.items;
  const dismiss = async (id: number, index: number) => {
    if (busy || list.loading || list.error) return;
    setBusy(true);
    try {
      const receipt = await call<{ changed: number }>('dismissAlerts', { ids: [id] });
      if (receipt?.changed !== 1) throw new Error(t('api.unexpectedResponse'));
      toast.success(t('alerts.alertDismissed'));
      focusAfterRead(index);
      await Promise.all([list.reload(), status.reload()]);
    } catch (e) {
      toast.error(t('alerts.couldNotDismiss'), errorText(e));
      await list.reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageFrame notice={staleNotice(list) ?? staleNotice(status)} header={header}>
      <div ref={region}>
        <Stack space="space.300">
          <FilterBar>
            <FilterSelect
              label={t('alerts.alertStatus')}
              inputId="alert-status"
              options={STATUS_OPTS}
              value={STATUS_OPTS.find((o) => o.value === filter) ?? STATUS_OPTS[0]}
              isDisabled={busy}
              onChange={(o) => setFilter(o?.value ?? 'undismissed')}
            />
          </FilterBar>
          {!items.length ? (
            <EmptyState
              headingLevel={2}
              headingSize="xsmall"
              header={t(filter === 'undismissed' ? 'alerts.noAlerts' : 'queue.none')}
              description={t(
                filter === 'undismissed' ? 'alerts.whenASnapshotDetectsNewAdmins' : 'queue.explain',
              )}
              primaryAction={
                filter === 'undismissed' ? undefined : (
                  <span data-ar-reset="">
                    <Button onClick={() => setFilter('undismissed')}>
                      {t('table.filter.clear')}
                    </Button>
                  </span>
                )
              }
            />
          ) : (
            <DynamicTable
              head={{
                cells: [
                  { key: 'sev', content: t('alerts.severity') },
                  { key: 'rule', content: t('alerts.rule') },
                  { key: 'title', content: t('alerts.alert') },
                  { key: 'when', content: t('activity.when') },
                  { key: 'snap', content: t('alerts.snapshot') },
                  { key: 'act', content: <ActionsHeader /> },
                ],
              }}
              rows={items.map((a, index) => ({
                key: String(a.id),
                cells: [
                  {
                    key: 'sev',
                    content: (
                      <Pill tone={a.severity === 'high' ? 'danger' : 'warning'}>
                        {a.severity === 'high'
                          ? t('alerts.high')
                          : a.severity === 'medium'
                            ? t('alerts.medium')
                            : t('alerts.low')}
                      </Pill>
                    ),
                  },
                  { key: 'rule', content: RULE_LABEL[a.rule] ?? a.rule },
                  {
                    key: 'title',
                    content: (
                      <Box>
                        <Box>{humanizePermissionKeys(trServer(a.title))}</Box>
                        {a.body ? (
                          <Text as="p" color="color.text.subtle">
                            {humanizePermissionKeys(trServer(a.body))}
                          </Text>
                        ) : null}
                      </Box>
                    ),
                  },
                  {
                    key: 'when',
                    content: <NoWrap>{formatLocal(a.createdAt)}</NoWrap>,
                  },
                  {
                    key: 'snap',
                    content: a.seq ? (
                      <span data-ar-record={a.dismissedAt ? '' : undefined}>
                        <LinkButton
                          ariaLabel={
                            t('alerts.snapshot') + ' #' + a.seq + ' · ' + trServer(a.title)
                          }
                          onClick={() => go('snapshots', { seq: String(a.seq) })}
                        >
                          #{a.seq}
                        </LinkButton>
                      </span>
                    ) : (
                      '—'
                    ),
                  },
                  {
                    key: 'act',
                    content: !a.dismissedAt ? (
                      <span data-ar-record="">
                        <LinkButton
                          isDisabled={busy || list.loading || !!list.error}
                          ariaLabel={t('alerts.dismiss') + ' · ' + trServer(a.title)}
                          onClick={() => void dismiss(a.id, index)}
                        >
                          {t('alerts.dismiss')}
                        </LinkButton>
                      </span>
                    ) : (
                      t('alerts.dismissed')
                    ),
                  },
                ],
              }))}
            />
          )}
          {pager(busy)}
        </Stack>
      </div>
    </PageFrame>
  );
}
