import Button, { IconButton } from '@atlaskit/button/new';
import { DropdownItem } from '@atlaskit/dropdown-menu';
import EmptyState from '@atlaskit/empty-state';
import RefreshIcon from '@atlaskit/icon/core/refresh';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Textfield from '@atlaskit/textfield';
import Toggle from '@atlaskit/toggle';
import { router } from '@forge/bridge';
import { useState } from 'react';
import DynamicTable from '../Table';
import { call, errorText } from '../api';
import { Section, RowMenu } from '../components';
import { useConfirm } from '../Confirm';
import { useCall } from '../data';
import { DrawerBody, DrawerFooter, LevelDrawer, type DrawerLevel } from '../Drawer';
import { downloadCsv, downloadJson } from '../export/download';
import { formatLocal, permissionLabel } from '../format';
import { t, type MessageKey } from '../i18n';
import { navItem } from '../routes';
import { useApp, useRefresh } from '../shared';
import { ActionsHeader } from '../skeletonTable';
import { SkeletonRoot } from '../skeletons';
import { useToast } from '../Toast';
import {
  ErrorState,
  FilterBar,
  FilterSelect,
  FormField,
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

export function PoliciesView() {
  const { status, siteUrl } = useApp();
  const toast = useToast();
  const meta = navItem('policies');
  const locked = status.data?.edition?.features?.policyRules === false;
  const data = useCall<Overview>(status.data && !locked ? 'getPolicies' : null, {});
  const [drawer, setDrawer] = useState<DrawerLevel[]>([]);
  const [confirmDialog, confirm] = useConfirm();
  const [evaluating, setEvaluating] = useState(false);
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
          <IconButton
            icon={RefreshIcon}
            label={t('getStarted.refresh')}
            isLoading={refreshing}
            onClick={() => void refresh()}
          />
          {!locked && data.data ? (
            <Button isLoading={evaluating} isDisabled={evaluating} onClick={() => void evaluate()}>
              {t('policies.evaluateNow')}
            </Button>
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
    <PageFrame notice={staleNotice(data)} header={header}>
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
            <Inline space="space.100">
              <Button onClick={() => void exportEvidence('json')}>
                {t('policies.exportJson')}
              </Button>
              <Button onClick={() => void exportEvidence('csv')}>{t('policies.exportCsv')}</Button>
            </Inline>
          }
        >
          {!d.policies.length ? (
            <EmptyState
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
                        label={t('policies.colEnabled')}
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
                      <RowMenu label={t('policies.actionsFor', { name: p.name })}>
                        <DropdownItem onClick={() => openForm(p)}>
                          {t('policies.edit')}
                        </DropdownItem>
                        <DropdownItem
                          onClick={() =>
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
                            })
                          }
                        >
                          {t('policies.delete')}
                        </DropdownItem>
                      </RowMenu>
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
            <EmptyState
              headingSize="xsmall"
              header={t('policies.noViolations')}
              description={t('policies.noViolationsDescription')}
            />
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
                      <LinkButton
                        onClick={() => void router.open(`${siteUrl ?? ''}/browse/${v.issueKey}`)}
                      >
                        {v.issueKey}
                      </LinkButton>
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
                        <RowMenu label={t('policies.actionsFor', { name: v.actorLabel })}>
                          <DropdownItem onClick={() => openWhy(v, names.get(v.policyId) ?? '')}>
                            {t('policies.showWhy')}
                          </DropdownItem>
                          <DropdownItem
                            onClick={() =>
                              void act(
                                () =>
                                  call('setViolationStatus', {
                                    id: v.id,
                                    status: v.status === 'open' ? 'acknowledged' : 'open',
                                  }),
                                t('policies.statusUpdated'),
                                t('policies.saveFailed'),
                              )
                            }
                          >
                            {v.status === 'open' ? t('policies.acknowledge') : t('policies.reopen')}
                          </DropdownItem>
                        </RowMenu>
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
        >
          <WorkItemsForm initial={d.workItems} onSaved={reload} />
        </Section>
      </Stack>
      <LevelDrawer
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
          <SectionMessage appearance="warning">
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
  const [d, setD] = useState<Draft>({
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const ruleOpts = RULE_TYPES.map((r) => ({ label: ruleLabel(r), value: r }));
  const sevOpts: Array<{ label: string; value: Severity }> = (
    ['low', 'medium', 'high'] as Severity[]
  ).map((s) => ({ label: severityLabel(s), value: s }));
  const needsSpace = d.ruleType !== 'max_site_admins';
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await call('savePolicy', {
        ...(policy ? { id: policy.id } : {}),
        name: d.name,
        description: d.description,
        ruleType: d.ruleType,
        severity: d.severity,
        spaceKey: d.spaceKey,
        permissionKey: d.permissionKey,
        targetAccountId: d.targetAccountId,
        targetGroupName: d.targetGroupName,
        allowedGroups: d.allowedGroups
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
        maxCount: d.maxCount === '' ? null : Number(d.maxCount),
        enabled: d.enabled,
        autoCreateIssue: d.autoCreateIssue,
      });
      toast.success(policy ? t('policies.saved') : t('policies.created'));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DrawerBody>
        <Stack space="space.300">
          <FormField label={t('policies.fieldName')}>
            {(id) => (
              <Textfield
                id={id}
                value={d.name}
                onChange={(e) => set('name', e.currentTarget.value)}
              />
            )}
          </FormField>
          <FormField label={t('policies.fieldDescription')}>
            {(id) => (
              <Textfield
                id={id}
                value={d.description}
                onChange={(e) => set('description', e.currentTarget.value)}
              />
            )}
          </FormField>
          <FormField
            label={t('policies.fieldRuleType')}
            helper={t(`policies.ruleHelp.${d.ruleType}` as MessageKey)}
          >
            {(id) => (
              <Select
                inputId={id}
                menuPosition="fixed"
                options={ruleOpts}
                value={ruleOpts.find((o) => o.value === d.ruleType)}
                onChange={(o) =>
                  set('ruleType', ((o as Opt | null)?.value as RuleType) ?? d.ruleType)
                }
              />
            )}
          </FormField>
          <FormField label={t('policies.fieldSeverity')}>
            {(id) => (
              <Select
                inputId={id}
                menuPosition="fixed"
                options={sevOpts}
                value={sevOpts.find((o) => o.value === d.severity)}
                onChange={(o) =>
                  set('severity', ((o as Opt | null)?.value as Severity) ?? d.severity)
                }
              />
            )}
          </FormField>
          {needsSpace ? (
            <FormField
              label={t('policies.fieldSpace')}
              helper={
                d.ruleType === 'forbidden_permission' ? t('policies.fieldSpaceOptional') : undefined
              }
            >
              {(id) => (
                <Textfield
                  id={id}
                  value={d.spaceKey}
                  onChange={(e) => set('spaceKey', e.currentTarget.value)}
                />
              )}
            </FormField>
          ) : null}
          {d.ruleType !== 'max_site_admins' && d.ruleType !== 'allowed_groups_only_space' ? (
            <FormField
              label={t('policies.fieldPermission')}
              helper={t('policies.fieldPermissionHelp')}
            >
              {(id) => (
                <Textfield
                  id={id}
                  value={d.permissionKey}
                  onChange={(e) => set('permissionKey', e.currentTarget.value)}
                />
              )}
            </FormField>
          ) : null}
          {d.ruleType === 'forbidden_actor_space' ? (
            <>
              <FormField label={t('policies.fieldAccount')} helper={t('policies.fieldAccountHelp')}>
                {(id) => (
                  <Textfield
                    id={id}
                    value={d.targetAccountId}
                    onChange={(e) => set('targetAccountId', e.currentTarget.value)}
                  />
                )}
              </FormField>
              <FormField label={t('policies.fieldGroup')}>
                {(id) => (
                  <Textfield
                    id={id}
                    value={d.targetGroupName}
                    onChange={(e) => set('targetGroupName', e.currentTarget.value)}
                  />
                )}
              </FormField>
            </>
          ) : null}
          {d.ruleType !== 'max_site_admins' ? (
            <FormField
              label={t('policies.fieldAllowedGroups')}
              helper={t('policies.fieldAllowedGroupsHelp')}
            >
              {(id) => (
                <Textfield
                  id={id}
                  value={d.allowedGroups}
                  onChange={(e) => set('allowedGroups', e.currentTarget.value)}
                />
              )}
            </FormField>
          ) : (
            <FormField label={t('policies.fieldMaxCount')}>
              {(id) => (
                <Textfield
                  id={id}
                  type="number"
                  value={d.maxCount}
                  onChange={(e) => set('maxCount', e.currentTarget.value)}
                />
              )}
            </FormField>
          )}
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
          {error ? (
            <SectionMessage appearance="error" title={t('policies.saveFailed')} headingLevel="h3">
              <Text as="p">{error}</Text>
            </SectionMessage>
          ) : null}
        </Stack>
      </DrawerBody>
      <DrawerFooter onCancel={onCancel}>
        <Button
          appearance="primary"
          isLoading={busy}
          isDisabled={!d.name.trim()}
          onClick={() => void save()}
        >
          {t('policies.save')}
        </Button>
      </DrawerFooter>
    </>
  );
}

function WorkItemsForm({ initial, onSaved }: { initial: WorkItems | null; onSaved: () => void }) {
  const toast = useToast();
  const [w, setW] = useState<WorkItems>(
    initial ?? {
      enabled: false,
      projectKey: '',
      issueType: 'Task',
      labels: ['accessradar', 'access-policy'],
      autoCreate: false,
    },
  );
  const [labels, setLabels] = useState(w.labels.join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await call('savePolicyWorkItems', {
        ...w,
        labels: labels
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean),
      });
      toast.success(t('policies.workItemsSaved'));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack space="space.200">
      <Text as="p" color="color.text.subtle">
        {t('policies.workItemsReadOnly')}
      </Text>
      <ToggleField
        label={t('policies.workItemsEnable')}
        isChecked={w.enabled}
        onChange={(v) => setW((x) => ({ ...x, enabled: v }))}
      />
      <FormField label={t('policies.workItemsProject')}>
        {(id) => (
          <Textfield
            id={id}
            value={w.projectKey}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setW((x) => ({ ...x, projectKey: value }));
            }}
          />
        )}
      </FormField>
      <FormField label={t('policies.workItemsType')}>
        {(id) => (
          <Textfield
            id={id}
            value={w.issueType}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setW((x) => ({ ...x, issueType: value }));
            }}
          />
        )}
      </FormField>
      <FormField label={t('policies.workItemsLabels')} helper={t('policies.workItemsLabelsHelp')}>
        {(id) => (
          <Textfield id={id} value={labels} onChange={(e) => setLabels(e.currentTarget.value)} />
        )}
      </FormField>
      <ToggleField
        label={t('policies.workItemsAuto')}
        helper={t('policies.workItemsAutoHelp')}
        isChecked={w.autoCreate}
        onChange={(v) => setW((x) => ({ ...x, autoCreate: v }))}
      />
      {error ? (
        <SectionMessage appearance="error" title={t('policies.saveFailed')} headingLevel="h3">
          <Text as="p">{error}</Text>
        </SectionMessage>
      ) : null}
      <Inline space="space.100">
        <Button appearance="primary" isLoading={busy} onClick={() => void save()}>
          {t('policies.save')}
        </Button>
      </Inline>
    </Stack>
  );
}
