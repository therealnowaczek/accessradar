import { ProgressButton } from '../ProgressButton';
import { OptionPicker } from '../OptionPicker';
import { CharacterCounter, ErrorMessage, RequiredAsterisk } from '@atlaskit/form';
import { counterText } from '../counterText';
import { MultiChoice } from '../MultiChoice';
import EmptyState from '@atlaskit/empty-state';
import { useMemo, useRef, useState } from 'react';
import { Box, Stack, Text } from '@atlaskit/primitives';
import Button from '@atlaskit/button/default/button';
import DynamicTable from '../Table';
import { RadioGroup } from '@atlaskit/radio';
import Textfield from '@atlaskit/textfield';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage from '@atlaskit/section-message';
import { call, errorText } from '../api';
import { RowActions } from '../components';
import { useCall } from '../data';
import { useConfirm } from '../Confirm';
import {
  usePanelDraft,
  DrawerBody,
  DrawerFooter,
  LevelSidePanel,
  type DrawerLevel,
} from '../Drawer';
import { NAME_MAX_LENGTH, isCampaignDraftValid } from '../formRules';
import { formatLocal } from '../format';
import { t } from '../i18n';
import { navItem } from '../routes';
import { useApp, useRefresh } from '../shared';
import { useToast } from '../Toast';
import {
  dateHelper,
  DateField,
  ErrorState,
  FormField,
  PageFrame,
  PageHeader,
  Pill,
  PlanNote,
  RadioField,
  staleNotice,
  RequiredLegend,
  focusInvalidField,
} from '../ui';
import { Phantom, SkeletonRoot } from '../skeletons';
import { SampleCampaign } from './SampleCampaign';
import { ActionsHeader, SkeletonTable } from '../skeletonTable';
import { trServer } from '../i18n/server';

type Campaign = {
  id: string;
  name: string;
  scope:
    { type: 'site' } | { type: 'projects'; ids: string[] } | { type: 'category'; ids: string[] };
  frequency: 'quarterly' | 'semiannual' | 'annual' | 'once';
  startAt: number;
  windowDays: number;
  delegateRule: 'projectLead' | 'map' | 'admin';
  reminderDays: number[];
  status: string;
  nextRunAt: number | null;
};

type Opt<T extends string = string> = { label: string; value: T };

type ProjectOpt = {
  id: string;
  key: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
};

const FREQ: Opt[] = [
  {
    get label() {
      return t('campaigns.quarterly');
    },
    value: 'quarterly',
  },
  {
    get label() {
      return t('campaigns.semiAnnual');
    },
    value: 'semiannual',
  },
  {
    get label() {
      return t('campaigns.annual');
    },
    value: 'annual',
  },
  {
    get label() {
      return t('campaigns.once');
    },
    value: 'once',
  },
];

const SCOPE_RADIOS = [
  {
    name: 'scope',
    value: 'site',
    get label() {
      return t('campaigns.entireSite');
    },
  },
  {
    name: 'scope',
    value: 'projects',
    get label() {
      return t('campaigns.selectedSpaces');
    },
  },
  {
    name: 'scope',
    value: 'category',
    get label() {
      return t('campaigns.spaceCategories');
    },
  },
];

const DELEGATE_RADIOS = [
  {
    name: 'delegate',
    value: 'projectLead',
    get label() {
      return t('campaigns.spaceLead');
    },
  },
  {
    name: 'delegate',
    value: 'admin',
    get label() {
      return t('campaigns.campaignOwnerMe');
    },
  },
];

function statusLozenge(status: string) {
  if (status === 'active') return <Pill tone="success">{t('campaigns.active')}</Pill>;
  if (status === 'paused' || status === 'paused_edition')
    return <Pill tone="warning">{t('campaigns.paused')}</Pill>;
  return <Pill>{status}</Pill>;
}

function toDateInput(ms: number) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fromDateInput(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 9, 0, 0, 0);
}

type Draft = {
  name: string;
  scopeType: 'site' | 'projects' | 'category';
  projectIds: string[];
  categoryIds: string[];
  frequency: string;
  startDate: string;
  windowDays: string;
  delegateRule: string;
  reminderDays: string;
};

const emptyDraft = (): Draft => ({
  name: '',
  scopeType: 'site',
  projectIds: [],
  categoryIds: [],
  frequency: 'quarterly',
  startDate: toDateInput(Date.now() + 7 * 86400_000),
  windowDays: '14',
  delegateRule: 'projectLead',
  reminderDays: '7,3,1',
});

function draftToPayload(d: Draft) {
  const scope =
    d.scopeType === 'site'
      ? { type: 'site' as const }
      : d.scopeType === 'projects'
        ? { type: 'projects' as const, ids: d.projectIds }
        : { type: 'category' as const, ids: d.categoryIds };
  return {
    name: d.name.trim(),
    scope,
    frequency: d.frequency,
    startAt: fromDateInput(d.startDate),
    windowDays: Number(d.windowDays) || 14,
    delegateRule: d.delegateRule,
    reminderDays: d.reminderDays
      .trim()
      .split(/[,\s]+/)
      .map(Number),
  };
}

export function CampaignsView() {
  const { go, status } = useApp();
  const toast = useToast();
  const meta = navItem('campaigns');
  const advanced = status.data?.edition?.features?.reviewCampaigns;
  const list = useCall<{ items: Campaign[] }>(advanced ? 'listCampaigns' : null);
  const projects = useCall<{ data: ProjectOpt[]; snapshot: { seq: number } | null }>(
    advanced ? 'exploreProjects' : null,
    {},
  );
  const [drawer, setDrawer] = useState<DrawerLevel[]>([]);
  const [confirmDialog, confirm] = useConfirm();
  const [busy, setBusy] = useState(false);

  const categoryOpts = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects.data?.data ?? []) {
      if (p.categoryId) map.set(p.categoryId, p.categoryName || p.categoryId);
    }
    return [...map].map(([value, label]) => ({ value, label }));
  }, [projects.data]);

  const projectOpts = useMemo(
    () =>
      (projects.data?.data ?? []).map((p) => ({
        value: p.id,
        label: `${p.key} · ${p.name}`,
      })),
    [projects.data],
  );

  const formLevel = (previous?: Draft): DrawerLevel => ({
    key: 'new',
    title: t('campaigns.newCampaign'),
    description: t('campaigns.scheduleARecurringAccessReview'),
    content: (
      <CampaignForm
        previous={previous}
        projects={projectOpts}
        categories={categoryOpts}
        onCancel={() => setDrawer([])}
        onPreview={async (draft) => {
          const preview = await call<CampaignPreview>('previewCampaign', draftToPayload(draft));
          if (
            !Array.isArray(preview?.projects) ||
            !Number.isSafeInteger(preview.totalProjects) ||
            preview.totalProjects < preview.projects.length ||
            !Array.isArray(preview.warnings)
          )
            throw new Error(t('api.unexpectedResponse'));
          setDrawer([
            formLevel(draft),
            {
              key: 'preview',
              title: t('campaigns.previewCampaign'),
              description:
                preview.totalProjects > preview.projects.length
                  ? t('campaigns.previewLimit', {
                      shown: preview.projects.length,
                      total: preview.totalProjects,
                    })
                  : t('campaigns.previewDescription', { count: preview.totalProjects }),
              content: (
                <PreviewBody
                  preview={preview}
                  owner={draft.delegateRule === 'admin'}
                  onBack={() => setDrawer((l) => l.slice(0, -1))}
                  onCreate={async () => {
                    const res = await call<{ id: string }>('saveCampaign', draftToPayload(draft));
                    if (!res?.id) throw new Error(t('api.unexpectedResponse'));
                    toast.success(t('campaigns.campaignCreated'));
                    setDrawer([]);
                    void list.reload();
                  }}
                />
              ),
            },
          ]);
        }}
      />
    ),
  });

  const header = (
    <PageHeader
      title={meta.title}
      description={meta.description}
      actions={
        advanced ? (
          <Button
            appearance="primary"
            isDisabled={busy || projects.loading || !!projects.error || !!list.error}
            onClick={() => setDrawer([formLevel()])}
          >
            {t('campaigns.newCampaign')}
          </Button>
        ) : null
      }
    />
  );

  if (status.data && advanced === false) {
    return (
      <PageFrame header={header}>
        <Stack space="space.300">
          <PlanNote benefit={t('planGate.campaigns')} />
          <SampleCampaign advanced={false} />
        </Stack>
      </PageFrame>
    );
  }

  if (list.error && !list.data)
    return (
      <PageFrame header={header}>
        <ErrorState
          title={t('campaigns.campaignsUnavailable')}
          message={list.error}
          retry={list.reload}
        />
      </PageFrame>
    );
  if (!list.data)
    return (
      <PageFrame header={header}>
        <SkeletonRoot>
          <SkeletonTable
            columns={[
              t('campaigns.name'),
              t('campaigns.frequency'),
              t('campaigns.nextRun'),
              t('campaigns.status'),
              <ActionsHeader key="a" />,
            ]}
            rows={4}
          />
        </SkeletonRoot>
      </PageFrame>
    );

  const items = list.data.items;
  const run = async (campaignId: string) => {
    setBusy(true);
    try {
      const r = await call<{ runId: string }>('startCampaignRun', { campaignId });
      toast.success(t('campaigns.campaignRunStarted'));
      openRun(r.runId);
      list.reload();
    } catch (e) {
      toast.error(t('campaigns.couldNotStartRun'), errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const pause = async (id: string) => {
    try {
      await call('pauseCampaign', { id });
      toast.success(t('campaigns.campaignPaused'));
      list.reload();
    } catch (e) {
      toast.error(t('campaigns.couldNotPause'), errorText(e));
    }
  };
  const remove = async (id: string) => {
    try {
      await call('deleteCampaign', { id });
      toast.success(t('campaigns.campaignDeleted'));
      list.reload();
    } catch (e) {
      toast.error(t('campaigns.couldNotDelete'), errorText(e));
    }
  };
  const confirmDelete = (c: Campaign) =>
    confirm({
      title: t('campaigns.deleteCampaignTitle', { name: c.name }),
      confirmLabel: t('campaigns.deleteCampaign'),
      onConfirm: () => remove(c.id),
      body: <Text as="p">{t('campaigns.theCampaignStopsSchedulingRunsAnd')}</Text>,
    });
  const openRun = (runId: string) => {
    setDrawer([
      {
        key: 'run',
        title: t('campaigns.campaignRun'),
        description: t('campaigns.perSpaceReviewsAndAssignees'),
        content: (
          <RunDetail
            runId={runId}
            onClose={() => setDrawer([])}
            goReview={(id) => go('reviews', { reviewId: id })}
          />
        ),
      },
    ]);
  };

  return (
    <PageFrame
      notice={
        staleNotice(list) ??
        (projects.error ? (
          <ErrorState
            title={t('projects.spacesUnavailable')}
            message={projects.error}
            retry={projects.reload}
          />
        ) : null)
      }
      header={header}
    >
      <Stack space="space.300">
        <Text as="p" color="color.text.subtle">
          {t('campaigns.delegatesAreRemindedInTheApp')}
        </Text>
        <SampleCampaign advanced />
        {!items.length ? (
          <EmptyState
            headingLevel={2}
            header={t('campaigns.scheduleYourFirstRecurringReview')}
            description={t('campaigns.campaignsCreatePerSpaceReviewsOn')}
          />
        ) : (
          <DynamicTable
            head={{
              cells: [
                { key: 'name', content: t('campaigns.name') },
                { key: 'freq', content: t('campaigns.frequency') },
                { key: 'next', content: t('campaigns.nextRun') },
                { key: 'status', content: t('campaigns.status') },
                { key: 'act', content: <ActionsHeader /> },
              ],
            }}
            rows={items.map((c) => ({
              key: c.id,
              cells: [
                { key: 'name', content: c.name },
                {
                  key: 'freq',
                  content: FREQ.find((o) => o.value === c.frequency)?.label ?? c.frequency,
                },
                {
                  key: 'next',
                  content: c.nextRunAt ? formatLocal(c.nextRunAt) : '—',
                },
                { key: 'status', content: statusLozenge(c.status) },
                {
                  key: 'act',
                  content: (
                    <RowActions
                      name={c.name}
                      items={[
                        ...(c.status === 'active'
                          ? [
                              {
                                label: t('campaigns.runNow'),
                                disabled: busy,
                                onClick: () => run(c.id),
                              },
                              {
                                label: t('campaigns.pause'),
                                disabled: busy,
                                onClick: () => pause(c.id),
                              },
                            ]
                          : []),
                        {
                          label: t('campaigns.delete'),
                          disabled: busy,
                          onClick: () => confirmDelete(c),
                        },
                      ]}
                    />
                  ),
                },
              ],
            }))}
            rowsPerPage={50}
            defaultPage={1}
          />
        )}
      </Stack>
      {confirmDialog}
      <LevelSidePanel
        levels={drawer}
        onBack={() => setDrawer((l) => l.slice(0, -1))}
        onClose={() => setDrawer([])}
      />
    </PageFrame>
  );
}

type CampaignPreview = {
  projects: Array<{
    id: string;
    key: string;
    assignee: string | null;
    assigneeName?: string | null;
    items: number;
  }>;
  warnings: string[];
  totalProjects: number;
};

function CampaignForm({
  previous,
  projects,
  categories,
  onCancel,
  onPreview,
}: {
  previous?: Draft;
  projects: Opt[];
  categories: Opt[];
  onCancel: () => void;
  onPreview: (d: Draft) => Promise<void>;
}) {
  const [initial] = useState(emptyDraft);
  const fields = useRef<HTMLDivElement | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [visitedName, setVisitedName] = useState(false);
  const [visitedScope, setVisitedScope] = useState(false);
  const [d, setD] = useState(previous ?? initial);
  const [invalidDate, setInvalidDate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setError('');
    setD((x) => ({ ...x, [k]: v }));
  };
  const dirty = JSON.stringify(initial) !== JSON.stringify(d) || invalidDate;
  const cancel = usePanelDraft({ dirty, busy }, onCancel);
  const windowValid =
    Number.isInteger(Number(d.windowDays)) &&
    Number(d.windowDays) >= 1 &&
    Number(d.windowDays) <= 90;
  const reminderValid =
    /^\s*\d+(?:(?:\s*,\s*|\s+)\d+)*\s*$/.test(d.reminderDays) &&
    d.reminderDays
      .trim()
      .split(/[,\s]+/)
      .every((n) => Number(n) <= 366);
  const valid = isCampaignDraftValid(d) && !invalidDate && reminderValid;
  const nameError = !d.name.trim()
    ? t('campaigns.nameRequired')
    : d.name.length > NAME_MAX_LENGTH
      ? t('form.maxLength', { max: NAME_MAX_LENGTH })
      : '';
  const showName = Boolean(nameError && (attempted || visitedName));
  const selectSpaces = d.scopeType === 'projects';
  const scopeOptions = selectSpaces ? projects : categories;
  const scopeField = selectSpaces ? 'projectIds' : 'categoryIds';
  const scopeError =
    (attempted || visitedScope) && !d[scopeField].length
      ? t(selectSpaces ? 'reviewsView.pickAtLeastOneSpace' : 'campaigns.pickCategory')
      : '';
  const preview = async () => {
    if (busy) return;
    if (!valid) {
      setAttempted(true);
      requestAnimationFrame(() =>
        focusInvalidField(
          fields.current?.querySelector<HTMLElement>(
            'input[aria-invalid=true],input:invalid,[aria-invalid=true] input,[data-field-invalid=true] input',
          ),
        ),
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onPreview(d);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DrawerBody>
        <Box
          ref={(node: HTMLDivElement | null) => {
            fields.current = node;
            if (node) node.inert = busy;
          }}
        >
          <Stack space="space.300">
            <RequiredLegend />
            <FormField
              label={
                <>
                  {t('campaigns.name')}
                  <RequiredAsterisk />
                </>
              }
            >
              {(id) => (
                <>
                  <Textfield
                    isCompact
                    id={id}
                    value={d.name}
                    onChange={(e) => set('name', e.currentTarget.value)}
                    aria-invalid={showName}
                    isInvalid={showName}
                    aria-required
                    onBlur={() => setVisitedName(true)}
                    aria-describedby={showName ? id + '-error' : id + '-character-counter'}
                  />
                  <Box id={id + '-error'} aria-live="polite">
                    {showName ? (
                      <ErrorMessage iconLabel={t('message.error')}>{nameError}</ErrorMessage>
                    ) : null}
                  </Box>
                  <CharacterCounter
                    inputId={id}
                    maxCharacters={NAME_MAX_LENGTH}
                    currentValue={d.name}
                    {...counterText(d.name, NAME_MAX_LENGTH)}
                  />
                </>
              )}
            </FormField>
            <RadioField label={t('campaigns.scope')}>
              <RadioGroup
                options={SCOPE_RADIOS}
                value={d.scopeType}
                onChange={(e) => {
                  setVisitedScope(false);
                  set('scopeType', e.currentTarget.value as Draft['scopeType']);
                }}
              />
            </RadioField>
            {d.scopeType !== 'site' ? (
              <FormField
                label={
                  <>
                    {t(selectSpaces ? 'campaigns.spaces' : 'campaigns.categories')}
                    <RequiredAsterisk />
                  </>
                }
                helper={
                  !selectSpaces && !scopeError
                    ? t('campaigns.fromTheLatestSnapshotSSpace')
                    : undefined
                }
              >
                {(id, help) => (
                  <Box data-field-invalid={Boolean(scopeError)}>
                    <MultiChoice
                      inputId={id}
                      key={scopeField}
                      label={t(selectSpaces ? 'campaigns.spaces' : 'campaigns.categories')}
                      options={scopeOptions}
                      selected={scopeOptions.filter((o) => d[scopeField].includes(o.value))}
                      onChange={(opts) =>
                        set(
                          scopeField,
                          opts.map((o) => o.value),
                        )
                      }
                      onBlur={() => setVisitedScope(true)}
                      invalid={Boolean(scopeError)}
                      descriptionId={scopeError ? id + '-error' : help}
                    />
                    <Box id={id + '-error'} aria-live="polite">
                      {scopeError ? (
                        <ErrorMessage iconLabel={t('message.error')}>{scopeError}</ErrorMessage>
                      ) : null}
                    </Box>
                  </Box>
                )}
              </FormField>
            ) : null}
            <FormField label={t('campaigns.frequency')}>
              {(id) => (
                <OptionPicker
                  aria-label={t('campaigns.frequency')}
                  inputId={id}
                  options={FREQ}
                  value={FREQ.find((o) => o.value === d.frequency) ?? FREQ[0]}
                  onChange={(o) => set('frequency', (o as Opt | null)?.value ?? 'quarterly')}
                />
              )}
            </FormField>
            <FormField
              label={
                <>
                  {t('campaigns.startDateUtc')}
                  <RequiredAsterisk />
                </>
              }
              helper={dateHelper()}
            >
              {(id, helperId) => (
                <DateField
                  required
                  label={t('campaigns.startDateUtc')}
                  id={id}
                  describedBy={helperId}
                  value={d.startDate}
                  error={attempted && !d.startDate ? t('campaigns.pickDate') : undefined}
                  onInvalidChange={setInvalidDate}
                  onChange={(v) => set('startDate', v)}
                />
              )}
            </FormField>
            <FormField
              label={
                <>
                  {t('campaigns.reviewWindowDays')}
                  <RequiredAsterisk />
                </>
              }
            >
              {(id) => (
                <>
                  <Textfield
                    isCompact
                    id={id}
                    type="number"
                    value={d.windowDays}
                    min={1}
                    max={90}
                    step={1}
                    isInvalid={!windowValid}
                    aria-invalid={!windowValid}
                    aria-required
                    aria-describedby={windowValid ? undefined : id + '-error'}
                    onChange={(e) => set('windowDays', e.currentTarget.value)}
                  />
                  {!windowValid ? (
                    <Box id={id + '-error'}>
                      <ErrorMessage iconLabel={t('message.error')}>
                        {t('campaigns.windowError')}
                      </ErrorMessage>
                    </Box>
                  ) : null}
                </>
              )}
            </FormField>
            <RadioField label={t('campaigns.assignTo')}>
              <RadioGroup
                options={DELEGATE_RADIOS}
                value={d.delegateRule}
                onChange={(e) => set('delegateRule', e.currentTarget.value)}
              />
            </RadioField>
            <FormField
              label={
                <>
                  {t('campaigns.reminderDaysBeforeDue')}
                  <RequiredAsterisk />
                </>
              }
              helper={t('campaigns.commaSeparatedEG73')}
            >
              {(id, help) => (
                <>
                  <Textfield
                    isCompact
                    id={id}
                    value={d.reminderDays}
                    onChange={(e) => set('reminderDays', e.currentTarget.value)}
                    isInvalid={!reminderValid}
                    aria-invalid={!reminderValid}
                    aria-required
                    aria-describedby={reminderValid ? help : help + ' ' + id + '-error'}
                  />
                  {!reminderValid ? (
                    <Box id={id + '-error'}>
                      <ErrorMessage iconLabel={t('message.error')}>
                        {t('campaigns.reminderError')}
                      </ErrorMessage>
                    </Box>
                  ) : null}
                </>
              )}
            </FormField>
            {error ? (
              <Box role="alert">
                <SectionMessage
                  appearance="error"
                  iconLabel={t('message.error')}
                  title={t('campaigns.previewFailed')}
                  headingLevel="h3"
                >
                  <Text as="p">{error}</Text>
                </SectionMessage>
              </Box>
            ) : null}
          </Stack>
        </Box>
      </DrawerBody>
      <DrawerFooter onCancel={cancel} disabled={busy}>
        <ProgressButton
          appearance="primary"
          isDisabled={busy}
          busy={busy}
          onClick={() => void preview()}
        >
          {t('campaigns.preview')}
        </ProgressButton>
      </DrawerFooter>
    </>
  );
}

function PreviewBody({
  preview,
  owner,
  onBack,
  onCreate,
}: {
  preview: CampaignPreview;
  owner: boolean;
  onBack: () => void;
  /** Throws on failure; the error is shown inline under the table. */
  onCreate: () => Promise<void>;
}) {
  // Local state: a level's content is built once, so a parent flag would never update here.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  usePanelDraft({ dirty: true, busy, preserveOnBack: true }, onBack);
  const create = () => {
    setBusy(true);
    setError('');
    void onCreate()
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <DrawerBody>
        <Stack space="space.300">
          {preview.warnings.map((w) => (
            <SectionMessage key={w} appearance="warning" iconLabel={t('message.warning')}>
              <Text as="p">{trServer(w)}</Text>
            </SectionMessage>
          ))}
          <DynamicTable
            head={{
              cells: [
                { key: 'p', content: t('campaigns.space') },
                { key: 'a', content: t('campaigns.assignee') },
                { key: 'i', content: t('campaigns.itemsEst') },
              ],
            }}
            rows={preview.projects.map((p) => ({
              key: p.id,
              cells: [
                { key: 'p', content: p.key },
                {
                  key: 'a',
                  content: owner
                    ? t('campaigns.campaignOwnerMe')
                    : (p.assigneeName ??
                      (p.assignee ? t('campaigns.spaceLead') : t('campaigns.unassigned'))),
                },
                { key: 'i', content: String(p.items) },
              ],
            }))}
            rowsPerPage={50}
            defaultPage={1}
            emptyView={
              <EmptyState
                headingLevel={3}
                headingSize="xsmall"
                header={t('campaigns.noSpaces')}
                description={t('campaigns.adjustTheScopeAndTryAgain')}
              />
            }
          />
          {error ? (
            <SectionMessage
              appearance="error"
              iconLabel={t('message.error')}
              title={t('campaigns.couldNotCreateCampaign')}
              headingLevel="h3"
            >
              <Text as="p">{error}</Text>
            </SectionMessage>
          ) : null}
        </Stack>
      </DrawerBody>
      <DrawerFooter disabled={busy} onCancel={onBack} cancelLabel={t('drawer.back')}>
        <ProgressButton
          appearance="primary"
          isDisabled={!preview.totalProjects || busy}
          busy={busy}
          onClick={create}
        >
          {t('campaigns.createCampaign')}
        </ProgressButton>
      </DrawerFooter>
    </>
  );
}

function RunDetail({
  runId,
  onClose,
  goReview,
}: {
  runId: string;
  onClose: () => void;
  goReview: (reviewId: string) => void;
}) {
  const r = useCall<{
    run: {
      id: string;
      status: string;
      reviewCount: number;
      dueAt: number;
      seq: number | null;
      error: string | null;
    };
    assignments: Array<{
      reviewId: string;
      projectId: string;
      assignee: string | null;
      status: string;
      dueAt: number;
    }>;
  }>('getCampaignRun', { runId });
  const { refresh, refreshing } = useRefresh(() => r.reload());

  // The footer stays real in every state; only the body loads (R-10.7).
  const footer = (
    <DrawerFooter>
      <Button appearance="primary" onClick={onClose}>
        {t('adminNav.close')}
      </Button>
    </DrawerFooter>
  );
  if (r.error && !r.data)
    return (
      <>
        <DrawerBody>
          <ErrorState title={t('campaigns.runUnavailable')} message={r.error} retry={r.reload} />
        </DrawerBody>
        {footer}
      </>
    );
  if (!r.data)
    return (
      <>
        <DrawerBody>
          <SkeletonRoot>
            <Phantom width="70%" />
            <SkeletonTable
              columns={[
                t('campaigns.space'),
                t('campaigns.assignee'),
                t('campaigns.status'),
                t('campaigns.due'),
                <ActionsHeader key="a" />,
              ]}
              rows={4}
            />
          </SkeletonRoot>
        </DrawerBody>
        {footer}
      </>
    );

  const { run, assignments } = r.data;
  const done = assignments.filter((a) => a.status === 'submitted' || a.status === 'signed').length;
  const progress = assignments.length ? done / assignments.length : 0;
  const notice = staleNotice(r);

  return (
    <>
      <DrawerBody>
        <Stack space="space.300">
          {notice}
          <Text as="p" color="color.text.subtle">
            {run.seq != null
              ? t('campaigns.runSummaryWithSnapshot', {
                  status: run.status,
                  seq: run.seq,
                  count: run.reviewCount,
                  due: formatLocal(run.dueAt),
                })
              : t('campaigns.runSummary', {
                  status: run.status,
                  count: run.reviewCount,
                  due: formatLocal(run.dueAt),
                })}
          </Text>
          {run.error ? (
            <SectionMessage appearance="error" iconLabel={t('message.error')}>
              <Text as="p">{trServer(run.error)}</Text>
            </SectionMessage>
          ) : null}
          {assignments.length ? (
            <ProgressBar value={progress} ariaLabel={t('campaigns.assignmentProgress')} />
          ) : null}
          <DynamicTable
            head={{
              cells: [
                { key: 'p', content: t('campaigns.space') },
                { key: 'a', content: t('campaigns.assignee') },
                { key: 's', content: t('campaigns.status') },
                { key: 'd', content: t('campaigns.due') },
                { key: 'act', content: <ActionsHeader /> },
              ],
            }}
            rows={assignments.map((a) => ({
              key: a.reviewId,
              cells: [
                { key: 'p', content: a.projectId },
                { key: 'a', content: a.assignee ?? t('campaigns.unassigned') },
                {
                  key: 's',
                  content: (
                    <Pill
                      tone={
                        a.status === 'submitted' || a.status === 'signed' ? 'success' : 'neutral'
                      }
                    >
                      {a.status}
                    </Pill>
                  ),
                },
                { key: 'd', content: formatLocal(a.dueAt) },
                {
                  key: 'act',
                  content: (
                    <Button appearance="subtle" onClick={() => goReview(a.reviewId)}>
                      {t('campaigns.openReview')}
                    </Button>
                  ),
                },
              ],
            }))}
            rowsPerPage={50}
            defaultPage={1}
          />
          {run.status === 'materializing' ||
          run.status === 'waiting_snapshot' ||
          run.status === 'starting' ? (
            <ProgressButton
              busy={refreshing}
              isDisabled={refreshing}
              onClick={() => void refresh()}
            >
              {t('getStarted.refresh')}
            </ProgressButton>
          ) : null}
        </Stack>
      </DrawerBody>
      {footer}
    </>
  );
}
