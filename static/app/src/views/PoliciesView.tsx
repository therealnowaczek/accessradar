import { ProgressIconButton, ProgressButton } from '../ProgressButton';
import IssueAnchor from '@atlaskit/button/link';
import { Box } from '@atlaskit/primitives/compiled/box';
import { RadioGroup } from '@atlaskit/radio';
import { OptionPicker } from '../OptionPicker';
import Button from '@atlaskit/button/default/button';
import EmptyState from '@atlaskit/empty-state';
import RefreshIcon from '@atlaskit/icon/core/refresh';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import { EditForm, ValidatedField } from '../EditForm';
import Toggle from '@atlaskit/toggle';
import { router } from '@forge/bridge';
import { useRef, useState } from 'react';
import DynamicTable from '../Table';
import { call, errorText } from '../api';
import { NoFilterResults, Section, RowActions } from '../components';
import { useConfirm } from '../Confirm';
import { useCall } from '../data';
import { DrawerBody, LevelSidePanel, type DrawerLevel } from '../Drawer';
import { downloadCsv, downloadJson } from '../export/download';
import { formatLocal, getFormatLocale, permissionLabel } from '../format';
import { t, type MessageKey } from '../i18n';
import { navItem } from '../routes';
import { useApp, useRefresh } from '../shared';
import { ActionsHeader } from '../skeletonTable';
import { SkeletonRoot } from '../skeletons';
import { useToast } from '../Toast';
import {
  Details,
  ErrorState,
  FilterBar,
  FilterSelect,
  FormField,
  RadioField,
  LinkButton,
  Metric,
  MetricGrid,
  NoWrap,
  PageFrame,
  PageHeader,
  PathList,
  Pill,
  PlanNote,
  staleNotice,
  ToggleField,
  RequiredLegend,
} from '../ui';

type RuleType =
  | 'forbidden_actor_space'
  | 'allowed_groups_only_space'
  | 'forbidden_permission'
  | 'max_site_admins';
type Severity = 'low' | 'medium' | 'high';
type ViolationStatus = 'open' | 'acknowledged' | 'resolved';

type Policy = {
  id: string;
  name: string;
  description: string | null;
  ruleType: RuleType;
  severity: Severity;
  spaceKey: string | null;
  permissionKey: string | null;
  targetAccountId: string | null;
  targetGroupName: string | null;
  allowedGroups: string[];
  maxCount: number | null;
  enabled: boolean;
  autoCreateIssue: boolean;
  openViolations: number;
};

type Why = {
  rule: RuleType;
  paths: Array<{ permission: string; path: string; code: string }>;
  adminGroups?: string[];
  adminCount?: number;
  maxCount?: number;
  partial?: boolean;
};

type Violation = {
  id: number;
  policyId: string;
  snapshotId: number;
  status: ViolationStatus;
  actorType: string;
  actorKey: string;
  actorLabel: string;
  spaceKey: string | null;
  permissionKey: string | null;
  why: Why;
  issueKey: string | null;
  firstSeenAt: number;
  lastSeenAt: number;
  resolvedAt: number | null;
};

type WorkItems = {
  enabled: boolean;
  projectKey: string;
  issueType: string;
  labels: string[];
  autoCreate: boolean;
};

type Overview = {
  locked: boolean;
  features: { policyRules: boolean; jiraWorkItems: boolean };
  policies: Policy[];
  violations: Violation[];
  run: { at: number; snapshotSeq: number; trigger: string } | null;
  workItems: WorkItems | null;
  latestSnapshot: number | null;
};

const RULE_TYPES: RuleType[] = [
  'forbidden_actor_space',
  'allowed_groups_only_space',
  'forbidden_permission',
  'max_site_admins',
];

const ruleLabel = (r: RuleType) => t(`policies.rule.${r}` as MessageKey);
const severityLabel = (s: Severity) => t(`policies.severity.${s}` as MessageKey);
const statusLabel = (s: ViolationStatus) => t(`policies.status.${s}` as MessageKey);

function ruleSummary(p: Policy): string {
  const permission = p.permissionKey
    ? permissionLabel(p.permissionKey)
    : t('policies.anyPermission');
  switch (p.ruleType) {
    case 'forbidden_actor_space':
      return t('policies.summaryForbiddenActor', {
        actor: p.targetAccountId ?? p.targetGroupName ?? t('policies.anyoneNotAllowed'),
        space: p.spaceKey ?? '',
        permission,
      });
    case 'allowed_groups_only_space':
      return t('policies.summaryAllowlist', {
        space: p.spaceKey ?? '',
        groups: p.allowedGroups.join(', '),
      });
    case 'forbidden_permission':
      return t('policies.summaryForbiddenPermission', {
        permission,
        space: p.spaceKey ?? t('policies.siteWide'),
      });
    default:
      return t('policies.summaryMaxAdmins', { count: p.maxCount ?? 0 });
  }
}

export function whyLines(v: Pick<Violation, 'why'>): string[] {
  const lines = (v.why?.paths ?? []).map((p) => `${permissionLabel(p.permission)}: ${p.path}`);
  if (v.why?.adminCount !== undefined)
    lines.push(t('policies.adminCountLine', { count: v.why.adminCount, max: v.why.maxCount ?? 0 }));
  return lines;
}

type Opt = { label: string; value: string };

function IssueLink({ issueKey }: { issueKey: string }) {
  const { siteUrl } = useApp();
  const pending = useRef(false);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  async function openIssue() {
    if (pending.current) return;
    pending.current = true;
    setFailedKey(null);
    try {
      await router.open(`/browse/${issueKey}`);
    } catch {
      setFailedKey(issueKey);
    } finally {
      pending.current = false;
    }
  }
  return (
    <Stack space="space.050" alignInline="start">
      <IssueAnchor
        href={`${siteUrl ?? ''}/browse/${issueKey}`}
        appearance="subtle"
        spacing="compact"
        onClick={(event) => {
          event.preventDefault();
          void openIssue();
        }}
      >
        {issueKey}
      </IssueAnchor>
      {failedKey === issueKey ? (
        <Box role="alert">
          <Text color="color.text.danger">{t('issue.openFailed')}</Text>
        </Box>
      ) : null}
    </Stack>
  );
}

export function PoliciesView() {
  const { status } = useApp();
  const toast = useToast();
  const meta = navItem('policies');
  const locked = status.data?.edition?.features?.policyRules === false;
  const data = useCall<Overview>(status.data && !locked ? 'getPolicies' : null, {});
  const [drawer, setDrawer] = useState<DrawerLevel[]>([]);
  const [confirmDialog, confirm] = useConfirm();
  const [evaluating, setEvaluating] = useState(false);
  const [workItemsSaved, setWorkItemsSaved] = useState(false);
  const [policyFilter, setPolicyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const { refresh, refreshing } = useRefresh(async () => {
    const [a, b] = await Promise.all([data.reload(), status.reload()]);
    return a && b;
  });

  const reload = () => void data.reload();

  const evaluate = async () => {
    setEvaluating(true);
    try {
      const r = await call<{ opened: number; resolved: number; open: number }>('evaluatePolicies');
      toast.success(
        t('policies.evaluated', { opened: r.opened, resolved: r.resolved, open: r.open }),
      );
      reload();
    } catch (e) {
      toast.error(t('policies.evaluateFailed'), errorText(e));
    } finally {
      setEvaluating(false);
    }
  };

  const openForm = (policy?: Policy) =>
    setDrawer([
      {
        key: policy ? `edit-${policy.id}` : 'new',
        title: policy ? t('policies.editPolicy') : t('policies.addPolicy'),
        description: t('policies.formDescription'),
        content: (
          <PolicyForm
            policy={policy}
            onCancel={() => setDrawer([])}
            onSaved={() => {
              setDrawer([]);
              reload();
            }}
          />
        ),
      },
    ]);

  const openWhy = (v: Violation, policyName: string) =>
    setDrawer([
      {
        key: `why-${v.id}`,
        title: t('policies.whyTitle'),
        description: `${policyName}: ${v.actorLabel}`,
        content: <WhyBody v={v} />,
      },
    ]);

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
          {!locked && data.data ? (
            <ProgressButton
              busy={evaluating}
              isDisabled={evaluating}
              onClick={() => void evaluate()}
            >
              {t('policies.evaluateNow')}
            </ProgressButton>
          ) : null}
          {/* R-3.2: with no policies the empty state carries the only "Add policy" CTA. */}
          {!locked && data.data && data.data.policies.length > 0 ? (
            <Button appearance="primary" onClick={() => openForm()}>
              {t('policies.addPolicy')}
            </Button>
          ) : null}
        </>
      }
    />
  );

  if (locked) {
    return (
      <PageFrame header={header}>
        <Stack space="space.300">
          <PlanNote benefit={t('planGate.policies')} />
          <Section
            card
            title={t('policies.rulesTitle')}
            description={t('policies.rulesDescription')}
          >
            <Text as="p" color="color.text.subtle">
              {t('policies.lockedRules')}
            </Text>
          </Section>
          <Section card title={t('policies.violationsTitle')}>
            <Text as="p" color="color.text.subtle">
              {t('policies.lockedViolations')}
            </Text>
          </Section>
          <Section card title={t('policies.workItemsTitle')}>
            <PlanNote benefit={t('planGate.workItems')} />
          </Section>
        </Stack>
      </PageFrame>
    );
  }

  if (data.error && !data.data)
    return (
      <PageFrame header={header}>
        <ErrorState title={t('policies.unavailable')} message={data.error} retry={data.reload} />
      </PageFrame>
    );
  if (!data.data)
    return (
      <PageFrame header={header}>
        <SkeletonRoot>
          <MetricGrid>
            {[0, 1, 2, 3].map((i) => (
              <Metric key={i} label=" " value=" " />
            ))}
          </MetricGrid>
        </SkeletonRoot>
      </PageFrame>
    );

  const d = data.data;
  const editWorkItems = () => {
    setWorkItemsSaved(false);
    setDrawer([
      {
        key: 'work-items',
        title: t('policies.editWorkItems'),
        description: t('policies.workItemsReadOnly'),
        content: (
          <WorkItemsForm
            initial={d.workItems}
            onCancel={() => setDrawer([])}
            onSaved={() => {
              setDrawer([]);
              setWorkItemsSaved(true);
              reload();
            }}
          />
        ),
      },
    ]);
  };
  const names = new Map(d.policies.map((p) => [p.id, p.name]));
  const active = d.policies.filter((p) => p.enabled).length;
  const openViolations = d.violations.filter((v) => v.status !== 'resolved');
  const withItems = d.violations.filter((v) => v.issueKey).length;
  const violations = d.violations.filter(
    (v) =>
      (!policyFilter || v.policyId === policyFilter) &&
      (statusFilter === 'all' ||
        (statusFilter === 'active' ? v.status !== 'resolved' : v.status === statusFilter)),
  );

  const act = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    try {
      await fn();
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error(fail, errorText(e));
    }
  };

  const exportEvidence = async (format: 'json' | 'csv') => {
    try {
      const r = await call<{ filename: string; content: string }>('getPolicyEvidence', { format });
      if (format === 'csv') downloadCsv(r.filename, r.content);
      else downloadJson(r.filename, r.content);
      toast.success(t('policies.evidenceExported'));
    } catch (e) {
      toast.error(t('policies.evidenceFailed'), errorText(e));
    }
  };

  return (
    <PageFrame notice={staleNotice(data) ?? staleNotice(status)} header={header}>
      <Stack space="space.300">
        <MetricGrid>
          <Metric
            label={t('policies.kpiActive')}
            value={active}
            hint={t('policies.kpiActiveHint', { count: d.policies.length })}
          />
          <Metric
            label={t('policies.kpiOpen')}
            value={openViolations.length}
            hint={t('policies.kpiOpenHint', {
              count: openViolations.filter((v) => v.status === 'acknowledged').length,
            })}
          />
          <Metric
            label={t('policies.kpiWorkItems')}
            value={withItems}
            hint={
              d.workItems?.enabled ? t('policies.kpiWorkItemsOn') : t('policies.kpiWorkItemsOff')
            }
          />
          <Metric
            label={t('policies.kpiLastEvaluated')}
            value={d.run ? formatLocal(d.run.at) : t('policies.never')}
            hint={
              d.run
                ? t('policies.kpiLastEvaluatedHint', { seq: d.run.snapshotSeq })
                : t('policies.kpiLastEvaluatedNever')
            }
          />
        </MetricGrid>

        <Section
          card
          title={t('policies.rulesTitle')}
          description={t('policies.rulesDescription')}
          action={
            <Inline space="space.100" shouldWrap>
              <Button onClick={() => void exportEvidence('json')}>
                {t('policies.exportJson')}
              </Button>
              <Button onClick={() => void exportEvidence('csv')}>{t('policies.exportCsv')}</Button>
            </Inline>
          }
        >
          {!d.policies.length ? (
            <EmptyState
              headingLevel={3}
              headingSize="xsmall"
              header={t('policies.noPolicies')}
              description={t('policies.noPoliciesDescription')}
              primaryAction={
                <Button appearance="primary" onClick={() => openForm()}>
                  {t('policies.addPolicy')}
                </Button>
              }
            />
          ) : (
            <DynamicTable
              rowsPerPage={15}
              head={{
                cells: [
                  { key: 'name', content: t('policies.colPolicy') },
                  { key: 'rule', content: t('policies.colRule') },
                  { key: 'sev', content: t('policies.colSeverity') },
                  { key: 'open', content: t('policies.colOpen') },
                  { key: 'on', content: t('policies.colEnabled') },
                  { key: 'act', content: <ActionsHeader /> },
                ],
              }}
              rows={d.policies.map((p) => ({
                key: p.id,
                cells: [
                  {
                    key: 'name',
                    content: (
                      <Stack space="space.050">
                        <Text weight="medium">{p.name}</Text>
                        {p.description ? (
                          <Text size="small" color="color.text.subtle">
                            {p.description}
                          </Text>
                        ) : null}
                      </Stack>
                    ),
                  },
                  {
                    key: 'rule',
                    content: (
                      <Stack space="space.050">
                        <Text>{ruleLabel(p.ruleType)}</Text>
                        <Text size="small" color="color.text.subtle">
                          {ruleSummary(p)}
                        </Text>
                      </Stack>
                    ),
                  },
                  {
                    key: 'sev',
                    content: (
                      <Pill
                        tone={
                          p.severity === 'high'
                            ? 'danger'
                            : p.severity === 'medium'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {severityLabel(p.severity)}
                      </Pill>
                    ),
                  },
                  { key: 'open', content: p.openViolations },
                  {
                    key: 'on',
                    content: (
                      <Toggle
                        label={t('policies.colEnabled') + ' ' + p.name}
                        isChecked={p.enabled}
                        onChange={(e) =>
                          void act(
                            () => call('togglePolicy', { id: p.id, enabled: e.target.checked }),
                            e.target.checked ? t('policies.enabled') : t('policies.disabled'),
                            t('policies.saveFailed'),
                          )
                        }
                      />
                    ),
                  },
                  {
                    key: 'act',
                    content: (
                      <RowActions
                        name={p.name}
                        items={[
                          { label: t('policies.edit'), onClick: () => openForm(p) },
                          {
                            label: t('policies.delete'),
                            onClick: () =>
                              confirm({
                                title: t('policies.deleteTitle'),
                                body: t('policies.deleteBody', { name: p.name }),
                                confirmLabel: t('policies.delete'),
                                onConfirm: () =>
                                  act(
                                    () => call('deletePolicy', { id: p.id }),
                                    t('policies.deleted'),
                                    t('policies.saveFailed'),
                                  ),
                              }),
                          },
                        ]}
                      />
                    ),
                  },
                ],
              }))}
            />
          )}
        </Section>

        <Section
          card
          title={t('policies.violationsTitle')}
          description={t('policies.violationsDescription')}
        >
          <FilterBar>
            <FilterSelect<Opt>
              label={t('policies.filterPolicy')}
              inputId="policy-filter"
              options={[
                { label: t('policies.allPolicies'), value: '' },
                ...d.policies.map((p) => ({ label: p.name, value: p.id })),
              ]}
              value={
                policyFilter
                  ? {
                      label: names.get(policyFilter) ?? policyFilter,
                      value: policyFilter,
                    }
                  : { label: t('policies.allPolicies'), value: '' }
              }
              onChange={(o) => setPolicyFilter(o?.value ?? '')}
            />
            <FilterSelect<Opt>
              label={t('policies.filterStatus')}
              inputId="violation-status"
              options={[
                { label: t('policies.statusActive'), value: 'active' },
                { label: statusLabel('open'), value: 'open' },
                { label: statusLabel('acknowledged'), value: 'acknowledged' },
                { label: statusLabel('resolved'), value: 'resolved' },
                { label: t('policies.statusAll'), value: 'all' },
              ]}
              value={{
                label:
                  statusFilter === 'active'
                    ? t('policies.statusActive')
                    : statusFilter === 'all'
                      ? t('policies.statusAll')
                      : statusLabel(statusFilter as ViolationStatus),
                value: statusFilter,
              }}
              onChange={(o) => setStatusFilter(o?.value ?? 'active')}
            />
          </FilterBar>
          {!violations.length ? (
            policyFilter || statusFilter !== 'active' ? (
              <NoFilterResults
                headingLevel={3}
                onClear={() => {
                  setPolicyFilter('');
                  setStatusFilter('active');
                }}
              />
            ) : (
              <EmptyState
                headingLevel={3}
                headingSize="xsmall"
                header={t('policies.noViolations')}
                description={t('policies.noViolationsDescription')}
              />
            )
          ) : (
            <DynamicTable
              rowsPerPage={15}
              head={{
                cells: [
                  { key: 'actor', content: t('policies.colActor'), width: 20 },
                  { key: 'where', content: t('policies.colSpacePermission'), width: 15 },
                  { key: 'why', content: t('policies.colWhy'), width: 30 },
                  { key: 'status', content: t('policies.colStatus'), width: 11 },
                  { key: 'issue', content: t('policies.colWorkItem'), width: 12 },
                  { key: 'seen', content: t('policies.colLastSeen'), width: 12 },
                  { key: 'act', content: <ActionsHeader /> },
                ],
              }}
              rows={violations.map((v) => ({
                key: String(v.id),
                cells: [
                  {
                    key: 'actor',
                    content: (
                      <Stack space="space.050">
                        <Text>{v.actorLabel}</Text>
                        <Text size="small" color="color.text.subtle">
                          {names.get(v.policyId) ?? ''}
                        </Text>
                      </Stack>
                    ),
                  },
                  {
                    key: 'where',
                    content: `${v.spaceKey ?? t('policies.siteWide')} / ${
                      v.permissionKey
                        ? permissionLabel(v.permissionKey)
                        : t('policies.anyPermission')
                    }`,
                  },
                  {
                    key: 'why',
                    content: (
                      <div className="policies-why">
                        <LinkButton onClick={() => openWhy(v, names.get(v.policyId) ?? '')}>
                          {v.why?.paths?.[0]
                            ? `${permissionLabel(v.why.paths[0].permission)}: ${v.why.paths[0].path}`
                            : t('policies.showWhy')}
                        </LinkButton>
                      </div>
                    ),
                  },
                  {
                    key: 'status',
                    content: (
                      <Pill
                        tone={
                          v.status === 'open'
                            ? 'danger'
                            : v.status === 'acknowledged'
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {statusLabel(v.status)}
                      </Pill>
                    ),
                  },
                  {
                    key: 'issue',
                    content: v.issueKey ? (
                      <IssueLink key={v.issueKey} issueKey={v.issueKey} />
                    ) : v.status !== 'resolved' && d.workItems?.enabled ? (
                      <LinkButton
                        onClick={() =>
                          void act(
                            () => call('createViolationIssue', { id: v.id }),
                            t('policies.workItemCreated'),
                            t('policies.workItemFailed'),
                          )
                        }
                      >
                        {t('policies.createWorkItem')}
                      </LinkButton>
                    ) : (
                      <Text color="color.text.subtlest">{t('policies.noWorkItem')}</Text>
                    ),
                  },
                  { key: 'seen', content: <NoWrap>{formatLocal(v.lastSeenAt)}</NoWrap> },
                  {
                    key: 'act',
                    content:
                      v.status === 'resolved' ? null : (
                        <RowActions
                          name={v.actorLabel}
                          items={[
                            {
                              label: t('policies.showWhy'),
                              onClick: () => openWhy(v, names.get(v.policyId) ?? ''),
                            },
                            {
                              label:
                                v.status === 'open'
                                  ? t('policies.acknowledge')
                                  : t('policies.reopen'),
                              onClick: () =>
                                act(
                                  () =>
                                    call('setViolationStatus', {
                                      id: v.id,
                                      status: v.status === 'open' ? 'acknowledged' : 'open',
                                    }),
                                  t('policies.statusUpdated'),
                                  t('policies.saveFailed'),
                                ),
                            },
                          ]}
                        />
                      ),
                  },
                ],
              }))}
            />
          )}
        </Section>

        <Section
          card
          title={t('policies.workItemsTitle')}
          description={t('policies.workItemsDescription')}
          action={
            <Inline shouldWrap alignBlock="center" space="space.100">
              {workItemsSaved && (
                <Box role="status">
                  <Text color="color.text.success">{t('policies.workItemsSaved')}</Text>
                </Box>
              )}
              <Button aria-label={t('policies.editWorkItems')} onClick={editWorkItems}>
                {t('settings.edit')}
              </Button>
            </Inline>
          }
        >
          <Details
            rows={[
              [
                t('policies.workItemsEnable'),
                d.workItems?.enabled ? t('settings.on') : t('settings.off'),
              ],
              [t('policies.workItemsProject'), d.workItems?.projectKey || ''],
              [t('policies.workItemsType'), d.workItems?.issueType || ''],
              [t('policies.workItemsLabels'), d.workItems?.labels.join(', ') || ''],
              [
                t('policies.workItemsAuto'),
                d.workItems?.autoCreate ? t('settings.on') : t('settings.off'),
              ],
            ]}
          />
        </Section>
      </Stack>
      <LevelSidePanel
        levels={drawer}
        onBack={() => setDrawer((l) => l.slice(0, -1))}
        onClose={() => setDrawer([])}
      />
      {confirmDialog}
    </PageFrame>
  );
}

function WhyBody({ v }: { v: Violation }) {
  return (
    <DrawerBody>
      <Stack space="space.200">
        <Text as="p">
          {t('policies.whyIntro', {
            actor: v.actorLabel,
            space: v.spaceKey ?? t('policies.siteWide'),
          })}
        </Text>
        <PathList paths={whyLines(v)} />
        {v.why?.partial ? (
          <SectionMessage appearance="warning" iconLabel={t('message.warning')}>
            <Text as="p">{t('policies.whyPartial')}</Text>
          </SectionMessage>
        ) : null}
        <Text size="small" color="color.text.subtle">
          {t('policies.whySnapshot', { seq: v.snapshotId })}
        </Text>
      </Stack>
    </DrawerBody>
  );
}

type Draft = {
  name: string;
  description: string;
  ruleType: RuleType;
  severity: Severity;
  spaceKey: string;
  permissionKey: string;
  targetAccountId: string;
  targetGroupName: string;
  allowedGroups: string;
  maxCount: string;
  enabled: boolean;
  autoCreateIssue: boolean;
};

const splitUnique = (values: string) => [
  ...new Set(
    values
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  ),
];
const requiredText = (value: string, max: number, required = true) =>
  required && !value.trim()
    ? t('form.enterValue')
    : value.trim().length > max
      ? t('form.maxLength', { max })
      : undefined;
function keyError(value: string, required: boolean, permission = false) {
  const key = value.trim();
  if (!key) return required ? t('form.enterValue') : undefined;
  const valid = permission
    ? /^[A-Z][A-Z0-9_]{1,63}$/.test(key.toUpperCase())
    : /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key);
  return valid ? undefined : t('policies.keyFormat', { min: permission ? 2 : 1 });
}

function PolicyForm({
  policy,
  onCancel,
  onSaved,
}: {
  policy?: Policy;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [initial] = useState<Draft>({
    name: policy?.name ?? '',
    description: policy?.description ?? '',
    ruleType: policy?.ruleType ?? 'forbidden_actor_space',
    severity: policy?.severity ?? 'medium',
    spaceKey: policy?.spaceKey ?? '',
    permissionKey: policy?.permissionKey ?? '',
    targetAccountId: policy?.targetAccountId ?? '',
    targetGroupName: policy?.targetGroupName ?? '',
    allowedGroups: policy?.allowedGroups.join(', ') ?? '',
    maxCount:
      policy?.maxCount === null || policy?.maxCount === undefined ? '' : String(policy.maxCount),
    enabled: policy?.enabled ?? true,
    autoCreateIssue: policy?.autoCreateIssue ?? false,
  });
  const [d, setD] = useState(initial);
  const [attempted, setAttempted] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const ruleOpts = RULE_TYPES.map((r) => ({ label: ruleLabel(r), value: r }));
  const sevOpts = (['low', 'medium', 'high'] as const).map((value) => ({
    name: 'policy-severity',
    label: severityLabel(value),
    value,
  }));
  const needsSpace = d.ruleType !== 'max_site_admins';
  const actor = d.ruleType === 'forbidden_actor_space';
  const needsPermission = d.ruleType === 'forbidden_permission';
  const groupsRule = d.ruleType === 'allowed_groups_only_space';
  const allowedGroups = needsSpace ? splitUnique(d.allowedGroups) : [];
  const max = Number(d.maxCount);
  const invalid = {
    name: requiredText(d.name, 200),
    description: requiredText(d.description, 1000, false),
    spaceKey: needsSpace ? keyError(d.spaceKey, !needsPermission) : undefined,
    permissionKey:
      actor || needsPermission ? keyError(d.permissionKey, needsPermission, true) : undefined,
    targetAccountId:
      actor && d.targetAccountId.trim() && !/^[\w:-]{1,128}$/.test(d.targetAccountId.trim())
        ? t('policies.accountFormat')
        : undefined,
    targetGroupName: actor
      ? d.targetAccountId.trim() && d.targetGroupName.trim()
        ? t('policies.oneTarget')
        : requiredText(d.targetGroupName, 255, false)
      : undefined,
    allowedGroups:
      groupsRule && !allowedGroups.length
        ? t('form.enterValue')
        : allowedGroups.length > 50 || allowedGroups.some((group) => group.length > 255)
          ? t('policies.groupsLimit')
          : undefined,
    maxCount:
      !needsSpace && (!d.maxCount.trim() || !Number.isInteger(max) || max < 0 || max > 10000)
        ? t('settings.wholeNumber', { min: 0, max: (10000).toLocaleString(getFormatLocale()) })
        : undefined,
  };
  const save = async () => {
    await call('savePolicy', {
      ...(policy ? { id: policy.id } : {}),
      name: d.name.trim(),
      description: d.description.trim(),
      ruleType: d.ruleType,
      severity: d.severity,
      spaceKey: needsSpace ? d.spaceKey.trim() : null,
      permissionKey: actor || needsPermission ? d.permissionKey.trim() : null,
      targetAccountId: actor ? d.targetAccountId.trim() : null,
      targetGroupName: actor ? d.targetGroupName.trim() : null,
      allowedGroups,
      maxCount: needsSpace ? null : max,
      enabled: d.enabled,
      autoCreateIssue: d.autoCreateIssue,
    });
    toast.success(policy ? t('policies.saved') : t('policies.created'));
    onSaved();
  };
  const field = (
    key: keyof typeof invalid,
    label: MessageKey,
    required = false,
    helper?: MessageKey,
  ) => (
    <ValidatedField
      key={key}
      label={t(label)}
      required={required}
      helper={helper ? t(helper) : undefined}
      value={d[key]}
      onChange={(value) => set(key, value)}
      attempted={attempted}
      error={invalid[key]}
      number={key === 'maxCount'}
    />
  );
  return (
    <EditForm
      dirty={JSON.stringify(d) !== JSON.stringify(initial)}
      create={!policy}
      onSave={save}
      onCancel={onCancel}
      invalid={Object.values(invalid).some(Boolean)}
      onInvalid={() => setAttempted(true)}
      label={policy ? t('settings.save') : t('policies.addPolicy')}
    >
      <RequiredLegend />
      {field('name', 'policies.fieldName', true)}
      {field('description', 'policies.fieldDescription')}
      <FormField
        label={t('policies.fieldRuleType')}
        helper={t(`policies.ruleHelp.${d.ruleType}` as MessageKey)}
      >
        {(id) => (
          <OptionPicker
            aria-label={t('policies.fieldRuleType')}
            inputId={id}
            options={ruleOpts}
            value={ruleOpts.find((o) => o.value === d.ruleType)}
            onChange={(o) => set('ruleType', ((o as Opt | null)?.value as RuleType) ?? d.ruleType)}
          />
        )}
      </FormField>
      <RadioField label={t('policies.fieldSeverity')}>
        <RadioGroup
          options={sevOpts}
          value={d.severity}
          onChange={(event) => set('severity', event.currentTarget.value as Severity)}
        />
      </RadioField>
      {needsSpace &&
        field(
          'spaceKey',
          'policies.fieldSpace',
          !needsPermission,
          needsPermission ? 'policies.fieldSpaceOptional' : undefined,
        )}
      {(actor || needsPermission) &&
        field(
          'permissionKey',
          'policies.fieldPermission',
          needsPermission,
          actor ? 'policies.fieldPermissionHelp' : undefined,
        )}
      {actor &&
        field('targetAccountId', 'policies.fieldAccount', false, 'policies.fieldAccountHelp')}
      {actor && field('targetGroupName', 'policies.fieldGroup')}
      {needsSpace
        ? field(
            'allowedGroups',
            'policies.fieldAllowedGroups',
            groupsRule,
            'policies.fieldAllowedGroupsHelp',
          )
        : field('maxCount', 'policies.fieldMaxCount', true)}
      <ToggleField
        label={t('policies.fieldEnabled')}
        isChecked={d.enabled}
        onChange={(v) => set('enabled', v)}
      />
      <ToggleField
        label={t('policies.fieldAutoCreate')}
        helper={t('policies.fieldAutoCreateHelp')}
        isChecked={d.autoCreateIssue}
        onChange={(v) => set('autoCreateIssue', v)}
      />
    </EditForm>
  );
}

function WorkItemsForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial: WorkItems | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const [baseline] = useState<WorkItems>(
    initial ?? {
      enabled: false,
      projectKey: '',
      issueType: 'Task',
      labels: ['accessradar', 'access-policy'],
      autoCreate: false,
    },
  );
  const [w, setW] = useState(baseline);
  const [labels, setLabels] = useState(w.labels.join(', '));
  const [attempted, setAttempted] = useState(false);
  const unique = splitUnique(labels);
  const projectError = keyError(w.projectKey, w.enabled);
  const typeError = requiredText(w.issueType, 60);
  const labelsError =
    unique.length > 10 || unique.some((label) => label.length > 255 || /\s/.test(label))
      ? t('policies.labelsLimit')
      : undefined;
  const save = async () => {
    await call('savePolicyWorkItems', {
      ...w,
      projectKey: w.projectKey.trim().toUpperCase(),
      issueType: w.issueType.trim(),
      labels: unique,
    });
    toast.success(t('policies.workItemsSaved'));
    onSaved();
  };
  return (
    <EditForm
      dirty={
        JSON.stringify(w) !== JSON.stringify(baseline) || labels !== baseline.labels.join(', ')
      }
      onSave={save}
      onCancel={onCancel}
      invalid={!!(projectError || typeError || labelsError)}
      onInvalid={() => setAttempted(true)}
    >
      <RequiredLegend />
      <ToggleField
        label={t('policies.workItemsEnable')}
        isChecked={w.enabled}
        onChange={(enabled) => setW({ ...w, enabled })}
      />
      <ValidatedField
        label={t('policies.workItemsProject')}
        value={w.projectKey}
        onChange={(projectKey) => setW({ ...w, projectKey })}
        required={w.enabled}
        attempted={attempted}
        error={projectError}
      />
      <ValidatedField
        label={t('policies.workItemsType')}
        value={w.issueType}
        onChange={(issueType) => setW({ ...w, issueType })}
        required
        attempted={attempted}
        error={typeError}
      />
      <ValidatedField
        label={t('policies.workItemsLabels')}
        value={labels}
        onChange={setLabels}
        helper={t('policies.workItemsLabelsHelp')}
        attempted={attempted}
        error={labelsError}
      />
      <ToggleField
        label={t('policies.workItemsAuto')}
        helper={t('policies.workItemsAutoHelp')}
        isChecked={w.autoCreate}
        onChange={(autoCreate) => setW({ ...w, autoCreate })}
      />
    </EditForm>
  );
}
