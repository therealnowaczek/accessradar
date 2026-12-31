import { ProgressButton } from '../ProgressButton';
import { useDecisionQueue } from '../DecisionQueue';
import EmptyState from '@atlaskit/empty-state';
import { useMemo, useState } from 'react';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import Button from '@atlaskit/button/default/button';
import DynamicTable from '../Table';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import { call, errorText, type ReviewItem, type ReviewSummary } from '../api';
import { SubjectCell, recheckDetail } from '../components';
import { useCall } from '../data';
import { formatLocal, permissionLabel } from '../format';
import { t } from '../i18n';
import { useToast } from '../Toast';
import { ErrorState, Metric, PageFrame, PageHeader, Pill, MetricGrid, staleNotice } from '../ui';
import { MetricGridPhantom, Phantom, SkeletonRoot } from '../skeletons';
import { ActionsHeader, SkeletonTable } from '../skeletonTable';
import { trServer } from '../i18n/server';

type Notice = {
  id: number;
  title: string;
  body: string | null;
  severity: string;
  kind: string;
  createdAt: number;
};

type MyAssignment = {
  requireKeepNote?: boolean;
  access: 'assignee' | 'site-admin' | 'not-assigned';
  assignment: {
    reviewId: string;
    projectId: string;
    assignee: string | null;
    status: string;
    dueAt: number;
  } | null;
  review: ReviewSummary | null;
  items: ReviewItem[];
  notices: Notice[];
  limitation: string | null;
  canStart?: boolean;
};

export function ProjectReviewView() {
  const toast = useToast();
  const mine = useCall<MyAssignment>('getMyAssignment');
  const [busy, setBusy] = useState(false);
  const d = mine.data;
  const decidable = useMemo(
    () => (d?.items ?? []).filter((i) => i.change !== 'removed'),
    [d?.items],
  );
  const recheck = decidable.filter((i) => i.recheck).length;
  const pending = decidable.filter((i) => !i.decision || i.recheck).length;
  const decided = decidable.length - pending;

  const readOnly =
    d?.assignment?.status !== 'open' ||
    d?.review?.status === 'signed' ||
    d?.access === 'not-assigned';
  const queue = useDecisionQueue({
    id: d?.assignment?.reviewId,
    assigned: true,
    items: decidable,
    requireKeepNote: d?.requireKeepNote,
    disabled: busy || readOnly || mine.loading || !!mine.error,
    reload: mine.reload,
  });

  const submit = async () => {
    if (!d?.assignment) return;
    setBusy(true);
    try {
      await call('submitAssignment', { reviewId: d.assignment.reviewId });
      toast.success(t('projectReview.submitted'), t('projectReviewView.adminWillSign'));
      mine.reload();
    } catch (e) {
      toast.error(t('projectReview.couldNotSubmit'), errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const startSelf = async () => {
    setBusy(true);
    try {
      await call('startSelfReview');
      toast.success(t('projectReview.selfStarted'));
      mine.reload();
    } catch (e) {
      toast.error(t('projectReview.couldNotStart'), errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (id: number) => {
    try {
      await call('dismissNotice', { id });
      mine.reload();
    } catch (e) {
      toast.error(t('alerts.couldNotDismiss'), errorText(e));
    }
  };

  const header = (
    <PageHeader
      title={t('projectReview.accessReview')}
      description={t('projectReview.reviewWhoHasKeyPermissionsIn')}
      actions={
        d?.assignment && d.access !== 'not-assigned' ? (
          <ProgressButton
            appearance="primary"
            busy={busy}
            isDisabled={pending > 0 || queue.locked}
            onClick={() => void submit()}
          >
            {t('projectReview.submitReview')}
          </ProgressButton>
        ) : null
      }
    />
  );

  if (mine.error && !d)
    return (
      <PageFrame header={header}>
        <ErrorState
          title={t('projectReview.accessReviewUnavailable')}
          message={mine.error}
          retry={mine.reload}
        />
      </PageFrame>
    );
  if (!d)
    return (
      <PageFrame header={header}>
        <SkeletonRoot>
          <Phantom height={72} />
          {/* The "Decided" tile has a hint, which sets the row height of every tile. */}
          <MetricGridPhantom count={4} />
          <SkeletonTable
            columns={[
              t('activity.who'),
              t('exceptions.permissions'),
              t('reviews.decision'),
              <ActionsHeader key="a" />,
            ]}
          />
        </SkeletonRoot>
      </PageFrame>
    );

  return (
    <PageFrame notice={queue.progress ? undefined : staleNotice(mine)} header={header}>
      <Stack space="space.300">
        {(d.notices ?? []).map((n) => (
          <SectionMessage
            key={n.id}
            appearance={n.severity === 'high' ? 'warning' : 'information'}
            iconLabel={n.severity === 'high' ? t('message.warning') : t('message.information')}
            title={trServer(n.title)}
            headingLevel="h2"
            actions={
              <SectionMessageAction onClick={() => void dismiss(n.id)}>
                {t('alerts.dismiss')}
              </SectionMessageAction>
            }
          >
            {n.kind === 'reminder' || n.kind === 'overdue' ? (
              // The stored body says "Open the Access review page in space settings", but this
              // banner is rendered on that very page.
              <Text as="p">{t('projectReview.reminderHere')}</Text>
            ) : n.body ? (
              <Text as="p">{trServer(n.body)}</Text>
            ) : null}
          </SectionMessage>
        ))}

        {d.limitation || !d.assignment || !d.review ? (
          <EmptyState
            headingLevel={2}
            header={t('projectReview.noAssignedReview')}
            description={
              d.canStart
                ? t('projectReview.startSelfDescription')
                : trServer(d.limitation) || t('projectReview.whenAJiraAdminRunsA')
            }
            primaryAction={
              d.canStart ? (
                <ProgressButton appearance="primary" busy={busy} onClick={() => void startSelf()}>
                  {t('projectReview.startSelf')}
                </ProgressButton>
              ) : undefined
            }
          />
        ) : (
          <>
            <SectionMessage
              appearance="information"
              iconLabel={t('message.information')}
              title={d.review.name}
              headingLevel="h2"
            >
              <Text as="p">
                {t('projectReviewView.dueSnapshot', {
                  date: formatLocal(d.assignment.dueAt),
                  seq: d.review.baseSeq,
                })}{' '}
                ·{' '}
                {d.access === 'site-admin' ? (
                  <Pill tone="info">{t('projectReview.viewingAsJiraAdmin')}</Pill>
                ) : (
                  <Pill tone="info">{t('projectReview.assignedToYou')}</Pill>
                )}
              </Text>
              <Text as="p" color="color.text.subtle">
                {t('projectReview.submitWhenEveryItemHasA')}
              </Text>
            </SectionMessage>
            {recheck ? (
              <SectionMessage
                appearance="warning"
                iconLabel={t('message.warning')}
                title={t('reviews.recheckTitle', { count: recheck })}
                headingLevel="h2"
              >
                <Text as="p">{t('projectReview.recheckBody')}</Text>
              </SectionMessage>
            ) : null}
            <MetricGrid>
              <Metric label={t('projectReview.items')} value={decidable.length} />
              <Metric
                label={t('projectReview.decided')}
                value={decided}
                hint={
                  pending
                    ? t('reviewsView.toGo', { count: pending })
                    : t('projectReview.allDecided')
                }
              />
              <Metric
                label={t('projectReview.keep')}
                value={decidable.filter((i) => i.decision === 'keep').length}
              />
              <Metric
                label={t('projectReview.revoke')}
                value={decidable.filter((i) => i.decision === 'revoke').length}
              />
            </MetricGrid>
            <DynamicTable
              caption={t('projectReview.items')}
              beforeRows={readOnly ? undefined : queue.toolbar}
              head={{
                cells: [
                  { key: 'who', content: t('activity.who') },
                  { key: 'perm', content: t('exceptions.permissions') },
                  { key: 'decision', content: t('reviews.decision') },
                  { key: 'actions', content: <ActionsHeader /> },
                ],
              }}
              rows={decidable.map((i) => ({
                key: String(i.idx),
                cells: [
                  {
                    key: i.subject.name,
                    content: (
                      <Inline as="span" alignBlock="center" shouldWrap>
                        {readOnly ? null : queue.checkbox(i)}
                        <SubjectCell subject={i.subject} />
                      </Inline>
                    ),
                  },
                  {
                    key: 'p',
                    content: i.permissions.map(permissionLabel).join(', '),
                  },
                  {
                    key: i.decision ?? '',
                    content: i.recheck ? (
                      <Stack as="span" space="space.100">
                        <Pill tone="warning">{t('reviews.recheck')}</Pill>
                        <Text color="color.text.subtle">
                          {recheckDetail(i.decision, i.recheck.currentPermissions)}
                        </Text>
                      </Stack>
                    ) : i.decision ? (
                      <Pill
                        tone={
                          i.decision === 'revoke'
                            ? 'danger'
                            : i.decision === 'exception'
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {t(
                          i.decision === 'keep'
                            ? 'projectReview.keep'
                            : i.decision === 'revoke'
                              ? 'projectReview.revoke'
                              : 'reviews.exception2',
                        )}
                      </Pill>
                    ) : (
                      <Text color="color.text.subtle">—</Text>
                    ),
                  },
                  {
                    key: 'a',
                    content: (
                      <Inline as="span" space="space.075" alignBlock="center" shouldWrap>
                        <Button
                          appearance="subtle"
                          isDisabled={queue.locked}
                          aria-label={t('projectReview.keep') + ' · ' + i.subject.name}
                          onClick={() => queue.askSingle(i, 'keep')}
                        >
                          {t('projectReview.keep')}
                        </Button>
                        <Button
                          appearance="subtle"
                          isDisabled={queue.locked}
                          aria-label={t('queue.mark') + ' · ' + i.subject.name}
                          onClick={() => queue.askSingle(i, 'revoke')}
                        >
                          {t('queue.mark')}
                        </Button>
                      </Inline>
                    ),
                  },
                ],
              }))}
              rowsPerPage={50}
              defaultPage={1}
            />
          </>
        )}
      </Stack>
    </PageFrame>
  );
}
