import { ProgressIconButton, ProgressButton } from '../ProgressButton';
import { t } from '../i18n';
import { snapshotStatLabel } from '../snapshotStats';
import EmptyState from '@atlaskit/empty-state';
import { useEffect, useRef } from 'react';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import Button from '@atlaskit/button/default/button';
import DynamicTable from '../Table';
import RefreshIcon from '@atlaskit/icon/core/refresh';
import { errorText, type Coverage, type Limitations, type Snapshot } from '../api';
import { CoverageLimitations, ExportMenu, Hash, Section, SnapshotLozenge } from '../components';
import { useCall } from '../data';
import { useInspection } from '../Inspection';
import { DrawerBody } from '../Drawer';
import { exportMatrix } from '../export/actions';
import { downloadCsv } from '../export/download';
import { coverageOnlyCsv } from '../export/evidence';
import { duration, formatLocal, formatUtc, relative, getFormatLocale } from '../format';
import { navItem } from '../routes';
import {
  exportContext,
  SnapshotProgress,
  useApp,
  useExporter,
  useRefresh,
  useSnapshots,
  useTakeSnapshot,
} from '../shared';
import { Details, ErrorState, LinkButton, PageFrame, PageHeader, staleNotice } from '../ui';
import { DetailsPhantom, SkeletonRoot } from '../skeletons';
import { SkeletonTable } from '../skeletonTable';

const TRIGGER: Record<string, string> = {
  get manual() {
    return t('snapshots.triggerManual');
  },
  get scheduled() {
    return t('snapshots.triggerScheduled');
  },
  get onboarding() {
    return t('snapshots.triggerOnboarding');
  },
  get dev() {
    return t('snapshots.triggerDev');
  },
};

export function SnapshotsView() {
  const { params, status } = useApp();
  const meta = navItem('snapshots');
  const snaps = useSnapshots();
  const take = useTakeSnapshot(snaps.reload);
  const inspection = useInspection();
  const opened = useRef<string>();
  const active = status.data?.active ?? snaps.data?.active ?? null;
  const latest = status.data?.latest?.seq;
  const { refresh, refreshing } = useRefresh(async () => {
    const [listOk, statusOk] = await Promise.all([snaps.reload(), status.reload()]);
    return listOk && statusOk;
  });

  useEffect(() => {
    void snaps.reload();
    // refresh the list when a running snapshot finishes
  }, [latest, active?.status]);

  const open = (s: Snapshot) =>
    inspection.show({
      key: String(s.seq),
      title: t('snapshots.snapshotNumber', { seq: s.seq }),
      description: formatLocal(s.startedAt),
      content: <SnapshotDrawer seq={s.seq} />,
    });

  useEffect(() => {
    const s = snaps.data?.snapshots.find((x) => String(x.seq) === params.seq);
    if (!params.seq) opened.current = undefined;
    if (s && opened.current !== params.seq) {
      opened.current = params.seq;
      open(s);
    }
  }, [snaps.data, params.seq]);

  const list = snaps.data?.snapshots ?? [];
  const header = (
    <PageHeader
      title={meta.title}
      description={meta.description}
      actions={
        <>
          <ProgressIconButton
            icon={RefreshIcon}
            label={t('getStarted.refresh')}
            busy={refreshing}
            onClick={() => void refresh()}
          />
          {/* No duplicate CTA: with no snapshots the empty state carries "Take snapshot now". */}
          {snaps.data && !list.length && !active ? null : (
            <ProgressButton
              appearance="primary"
              busy={take.busy}
              isDisabled={Boolean(active) || take.blocked}
              onClick={() => void take.run()}
            >
              {t('shared.takeSnapshotNow')}
            </ProgressButton>
          )}
        </>
      }
    />
  );
  return (
    <PageFrame notice={staleNotice(snaps) ?? staleNotice(status)} header={header}>
      {inspection.render(
        <Stack space="space.300">
          {active ? <SnapshotProgress active={active} /> : null}
          {snaps.error && !snaps.data ? (
            <ErrorState
              title={t('snapshots.snapshotsUnavailable')}
              message={snaps.error}
              retry={snaps.reload}
            />
          ) : !snaps.data ? (
            <SkeletonRoot>
              <SkeletonTable
                columns={[
                  t('alerts.snapshot'),
                  t('campaigns.status'),
                  t('snapshots.trigger'),
                  t('snapshots.duration'),
                  t('snapshots.contents'),
                  t('snapshots.apiCost'),
                ]}
              />
            </SkeletonRoot>
          ) : !list.length ? (
            <EmptyState
              headingLevel={2}
              header={t('snapshots.noSnapshotsYet')}
              description={t('snapshots.aSnapshotRecordsPermissionSchemesRoles')}
              // R-3.2: while a snapshot runs the header keeps its (disabled) button; no second CTA.
              primaryAction={
                active ? undefined : (
                  <ProgressButton
                    appearance="primary"
                    busy={take.busy}
                    isDisabled={take.blocked}
                    onClick={() => void take.run()}
                  >
                    {t('shared.takeSnapshotNow')}
                  </ProgressButton>
                )
              }
            />
          ) : (
            <DynamicTable
              {...inspection.table}
              head={{
                cells: [
                  { key: 'seq', content: t('alerts.snapshot'), isSortable: true },
                  { key: 'status', content: t('campaigns.status') },
                  { key: 'trigger', content: t('snapshots.trigger') },
                  { key: 'duration', content: t('snapshots.duration') },
                  { key: 'size', content: t('snapshots.contents') },
                  { key: 'cost', content: t('snapshots.apiCost') },
                ],
              }}
              rows={list.map((s) => ({
                isHighlighted: inspection.current === String(s.seq),
                key: String(s.seq),
                cells: [
                  {
                    key: s.seq,
                    content: (
                      <>
                        <LinkButton
                          entityId={String(s.seq)}
                          current={inspection.current === String(s.seq)}
                          onClick={() => open(s)}
                        >
                          #{s.seq} · {formatLocal(s.startedAt)}
                        </LinkButton>
                        <Text as="p" color="color.text.subtle">
                          {relative(s.startedAt)}
                        </Text>
                      </>
                    ),
                  },
                  { key: 'status', content: <SnapshotLozenge status={s.status} /> },
                  { key: 'trigger', content: TRIGGER[s.trigger] ?? s.trigger },
                  { key: 'd', content: duration(s.startedAt, s.finishedAt) },
                  {
                    key: 'size',
                    content: s.stats ? (
                      <Text color="color.text.subtle">
                        {t('snapshots.contentsSummary', {
                          spaces: s.stats.project ?? 0,
                          groups: s.stats.group ?? 0,
                          people: s.stats.person ?? 0,
                        })}
                      </Text>
                    ) : (
                      <Text color="color.text.subtle">—</Text>
                    ),
                  },
                  {
                    key: 'cost',
                    content: (
                      <Text color="color.text.subtle">
                        {t('snapshots.costSummary', {
                          calls: s.calls,
                          points: s.points.toLocaleString(getFormatLocale()),
                        })}
                      </Text>
                    ),
                  },
                ],
              }))}
              rowsPerPage={25}
              defaultPage={1}
              defaultSortKey="seq"
              defaultSortOrder="DESC"
            />
          )}
        </Stack>,
        (key) => {
          const row = list.find((item) => String(item.seq) === key);
          if (row) open(row);
        },
      )}
    </PageFrame>
  );
}

function SnapshotDrawer({ seq }: { seq: number }) {
  const { siteUrl } = useApp();
  const { run: exporter, busy: exporting } = useExporter();
  const r = useCall<Snapshot & { coverage: Coverage[]; limitations?: Limitations }>('getSnapshot', {
    seq,
  });
  if (r.error && !r.data)
    return (
      <DrawerBody>
        <ErrorState title={t('snapshots.snapshotUnavailable')} message={r.error} retry={r.reload} />
      </DrawerBody>
    );
  const s = r.data;
  if (!s)
    return (
      <DrawerBody>
        {/* The loaded level starts with these Details terms (R-10.1). */}
        <SkeletonRoot>
          <DetailsPhantom
            terms={[
              t('campaigns.status'),
              t('snapshots.started'),
              t('snapshots.finished'),
              t('snapshots.trigger'),
              t('snapshots.identity'),
              t('snapshots.apiCost'),
              t('snapshots.engineVersion'),
              t('snapshots.contentHash'),
            ]}
          />
        </SkeletonRoot>
      </DrawerBody>
    );
  const committed = s.status === 'complete' || s.status === 'partial';
  return (
    <DrawerBody>
      <Details
        rows={[
          [t('campaigns.status'), <SnapshotLozenge key="s" status={s.status} />],
          [t('snapshots.started'), `${formatLocal(s.startedAt)} · ${formatUtc(s.startedAt)}`],
          [
            t('snapshots.finished'),
            s.finishedAt
              ? `${formatLocal(s.finishedAt)} (${duration(s.startedAt, s.finishedAt)})`
              : '—',
          ],
          [t('snapshots.trigger'), TRIGGER[s.trigger] ?? s.trigger],
          [
            t('snapshots.identity'),
            s.collectorMode === 'app+impersonation'
              ? t('snapshots.identityAppWithFallback')
              : t('components.app'),
          ],
          [
            t('snapshots.apiCost'),
            t('snapshots.costSummaryDetailed', {
              calls: s.calls,
              points: s.points.toLocaleString(getFormatLocale()),
            }),
          ],
          [t('snapshots.engineVersion'), s.engineVersion],
          [t('snapshots.contentHash'), <Hash key="h" value={s.contentHash} />],
          ...(s.error ? ([[t('toast.error'), errorText(s.error)]] as Array<[string, string]>) : []),
        ]}
      />
      {s.stats ? (
        <Section title={t('snapshots.contents')}>
          <Details
            rows={Object.entries(s.stats).map(([k, v]) => [
              snapshotStatLabel(k),
              v.toLocaleString(getFormatLocale()),
            ])}
          />
        </Section>
      ) : null}
      <CoverageLimitations coverage={s.coverage ?? []} limitations={s.limitations} />
      {committed ? (
        <Section
          title={t('snapshots.export')}
          description={t('snapshots.accessMatrixWhoHasWhichPermission')}
        >
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <ExportMenu
              isLoading={exporting}
              label={t('projects.exportAccessMatrix')}
              onCsv={() =>
                void exporter(t('exportLabel.accessMatrixCsv'), () =>
                  exportMatrix('csv', s.seq, exportContext(siteUrl)),
                )
              }
              onPdf={() =>
                void exporter(t('exportLabel.accessMatrixPdf'), () =>
                  exportMatrix('pdf', s.seq, exportContext(siteUrl)),
                )
              }
              onMarkdown={() =>
                void exporter(t('exportLabel.accessMatrixMarkdown'), () =>
                  exportMatrix('md', s.seq, exportContext(siteUrl)),
                )
              }
              onJson={() =>
                void exporter(t('exportLabel.accessMatrixJson'), () =>
                  exportMatrix('json', s.seq, exportContext(siteUrl)),
                )
              }
            />
            <Button
              onClick={() =>
                void exporter(t('exportLabel.coverageCsv'), () => {
                  downloadCsv(
                    `accessradar_coverage_snapshot-${s.seq}.csv`,
                    coverageOnlyCsv(s, s.coverage ?? [], s.limitations, exportContext(siteUrl)),
                  );
                })
              }
            >
              {t('snapshots.downloadCoverageCsv')}
            </Button>
          </Inline>
        </Section>
      ) : null}
    </DrawerBody>
  );
}
