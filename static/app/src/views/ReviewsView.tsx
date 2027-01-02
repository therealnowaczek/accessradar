import { ProgressButton } from '../ProgressButton';
import { OptionPicker } from '../OptionPicker';
import { useDecisionQueue, expiryError } from '../DecisionQueue';
import { asLocalDate, formatLocalMonth } from '../format';
import { EditForm } from '../EditForm';
import { expiryEndOfDay } from '../../../../src/engine/exceptions';
import { CharacterCounter, ErrorMessage, RequiredAsterisk } from '@atlaskit/form';
import { counterText } from '../counterText';
import { MultiChoice } from '../MultiChoice';
import EmptyState from '@atlaskit/empty-state';
import { useEffect, useMemo, useState, useRef, useId } from 'react';
import { Box, Inline, Stack, Text } from '@atlaskit/primitives';
import Button from '@atlaskit/button/default/button';
import Checkbox from '@atlaskit/checkbox';
import DynamicTable from '../Table';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Textarea from '@atlaskit/textarea';
import Textfield from '@atlaskit/textfield';
import {
  call,
  errorText,
  type GroupRow,
  type ProjectRow,
  type ReviewDetail,
  type ReviewItem,
  type ReviewSummary,
  type WithSnapshot,
} from '../api';
import {
  CoverageLimitations,
  ExportMenu,
  Hash,
  RowActions,
  SearchField,
  Section,
  SnapshotPicker,
  SubjectCell,
  recheckDetail,
} from '../components';
import { useCall } from '../data';
import { useConfirm } from '../Confirm';
import {
  usePanelDraft,
  DrawerBody,
  DrawerFooter,
  LevelSidePanel,
  type DrawerLevel,
} from '../Drawer';
import {
  NAME_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  canStartReview,
  isDecisionChangeValid,
} from '../formRules';
import { downloadCsv, downloadJson, downloadMarkdown, downloadPdf } from '../export/download';
import { evidencePackJson, jsonFileName, reviewJson, serializeJson } from '../export/json';
import { reviewCsv, reviewFileName, reviewMarkdown, reviewPdf } from '../export/evidence';
import {
  evidencePackFileName,
  evidencePackPdf,
  type EvidencePackPayload,
} from '../export/evidencePack';
import { formatLocal, formatLocalDate, formatUtc, permissionLabel, timeZone } from '../format';
import { t, type MessageKey } from '../i18n';
import {
  deriveRemediation,
  revokeDecisions,
  type RemediationRow,
  type RemediationStatus,
} from '../remediation';
import { navItem } from '../routes';
import { exportContext, logExport, NoSnapshot, useApp, useExporter, useSnapshots } from '../shared';
import { useToast } from '../Toast';
import {
  dateHelper,
  DateField,
  Details,
  ErrorState,
  FilterBar,
  FilterSelect,
  FormField,
  RequiredLegend,
  LinkButton,
  Metric,
  PageFrame,
  PageHeader,
  pageBreadcrumbs,
  Pill,
  PlanGate,
  PlanNote,
  RadioField,
  WrapAnywhere,
  MetricGrid,
  PathList,
  staleNotice,
} from '../ui';
import {
  DetailsPhantom,
  FilterBarPhantom,
  MetricGridPhantom,
  Phantom,
  SkeletonRoot,
} from '../skeletons';
import { ActionsHeader, SkeletonTable } from '../skeletonTable';
import { trServer, trPath } from '../i18n/server';

const STATUS: Record<
  ReviewSummary['status'],
  { readonly label: string; tone: 'neutral' | 'info' | 'success' }
> = {
  draft: {
    get label() {
      return t('reviewsView.statusDraft');
    },
    tone: 'neutral',
  },
  in_progress: {
    get label() {
      return t('reviewsView.statusInProgress');
    },
    tone: 'info',
  },
  signed: {
    get label() {
      return t('overview.signed');
    },
    tone: 'success',
  },
};

export function ReviewsView() {
  const { params, go } = useApp();
  if (params.reviewId)
    return <ReviewDetailView id={params.reviewId} onBack={() => go('reviews')} />;
  return <ReviewList autoCreate={params.create === '1'} />;
}

/** All pages of the Advanced evidence pack (the server refuses on Standard). */
async function fetchEvidencePack(id: string) {
  const allItems: EvidencePackPayload['items'] = [];
  let page = 1;
  let first: EvidencePackPayload | null = null;
  for (;;) {
    const pack = await call<EvidencePackPayload>('getEvidencePack', { id, page, pageSize: 500 });
    if (!first) first = pack;
    allItems.push(...pack.items);
    if (!pack.nextPage) break;
    page = pack.nextPage;
  }
  if (!first) throw new Error(t('reviewsView.emptyEvidencePack'));
  return { first, allItems };
}

function ReviewList({ autoCreate }: { autoCreate: boolean }) {
  const { go, status } = useApp();
  const meta = navItem('reviews');
  const list = useCall<{ reviews: ReviewSummary[] }>('listReviews');
  const [drawer, setDrawer] = useState<DrawerLevel[]>([]);
  const [now] = useState(() => Date.now());
  const hasSnapshot = Boolean(status.data?.latest);
  const openCreate = () =>
    setDrawer([
      {
        key: 'create',
        title: t('reviews.startAnAccessReview'),
        description: t('reviews.itemsArePinnedToTheBase'),
        content: (
          <CreateReview
            onCreated={(id) => go('reviews', { reviewId: id })}
            onCancel={() => setDrawer([])}
          />
        ),
      },
    ]);
  useEffect(() => {
    if (autoCreate && hasSnapshot) openCreate();
  }, [autoCreate, hasSnapshot]);
  const reviews = list.data?.reviews ?? [];
  const hasChained = reviews.some((r) => r.status === 'signed' && r.chainSeq != null);
  // Signing, the hash chain and Verify are Advanced; the server refuses them on Standard too.
  const chainLocked =
    Boolean(status.data) && status.data?.edition?.features?.signatureChain === false;
  const openVerifyChain = () =>
    setDrawer([
      {
        key: 'verify-chain',
        title: t('reviews.verifySignatureChain2'),
        description: t('reviews.checksThatSignedReviewsFormA'),
        content: <VerifyChainPanel onDone={() => setDrawer([])} />,
      },
    ]);
  const header = (
    <PageHeader
      title={meta.title}
      description={meta.description}
      actions={
        <>
          {hasChained && !chainLocked ? (
            <Button appearance="subtle" onClick={openVerifyChain}>
              {t('reviews.verifyChain')}
            </Button>
          ) : null}
          {/* No duplicate CTA: an empty list carries "Start a review" in its empty state. */}
          {list.data && !reviews.length ? null : (
            <Button appearance="primary" isDisabled={!hasSnapshot} onClick={openCreate}>
              {t('overview.startAReview')}
            </Button>
          )}
        </>
      }
    />
  );
  return (
    <PageFrame notice={staleNotice(list)} header={header}>
      <Stack space="space.300">
        {list.error && !list.data ? (
          <ErrorState
            title={t('reviews.reviewsUnavailable')}
            message={list.error}
            retry={list.reload}
          />
        ) : !list.data || (status.loading && !status.data) ? (
          <SkeletonRoot>
            <SkeletonTable
              columns={[
                t('exceptions.review'),
                t('campaigns.status'),
                t('reviews.chain'),
                t('projectReview.decided'),
                t('projectReview.revoke'),
                t('campaigns.due'),
                t('overview.signed'),
              ]}
            />
          </SkeletonRoot>
        ) : !hasSnapshot && !reviews.length ? (
          <NoSnapshot description={t('reviews.firstSnapshot')} />
        ) : !reviews.length ? (
          <EmptyState
            headingLevel={2}
            header={t('overview.noReviewsYet')}
            description={t('reviews.startAReviewToListWho')}
            primaryAction={
              <Button appearance="primary" onClick={openCreate}>
                {t('overview.startAReview')}
              </Button>
            }
          />
        ) : (
          <DynamicTable
            head={{
              cells: [
                { key: 'name', content: t('exceptions.review'), isSortable: true },
                { key: 'status', content: t('campaigns.status'), isSortable: true },
                { key: 'chain', content: t('reviews.chain'), isSortable: true },
                { key: 'progress', content: t('projectReview.decided') },
                { key: 'flagged', content: t('projectReview.revoke'), isSortable: true },
                { key: 'due', content: t('campaigns.due'), isSortable: true },
                { key: 'signed', content: t('overview.signed'), isSortable: true },
              ],
            }}
            rows={reviews.map((r) => ({
              key: r.id,
              cells: [
                {
                  key: r.name.toLowerCase(),
                  content: (
                    <>
                      <LinkButton onClick={() => go('reviews', { reviewId: r.id })}>
                        {r.name}
                      </LinkButton>
                      <Text as="p" color="color.text.subtle">
                        {t('reviewsView.scopeSnapshot', {
                          scope:
                            r.scope.type === 'site'
                              ? t('reviews.wholeSite')
                              : t(
                                  r.scope.type === 'projects'
                                    ? 'reviewsView.spacesCount'
                                    : 'reviewsView.groupsCount',
                                  { count: r.scope.ids.length },
                                ),
                          seq: r.baseSeq,
                        })}
                      </Text>
                    </>
                  ),
                },
                {
                  key: r.status,
                  content: <Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill>,
                },
                {
                  key: r.chainSeq ?? 0,
                  content:
                    r.status === 'signed' ? (
                      r.chainSeq != null ? (
                        String(r.chainSeq)
                      ) : (
                        <Text color="color.text.subtle">{t('reviews.preChain')}</Text>
                      )
                    ) : (
                      <Text color="color.text.subtle">—</Text>
                    ),
                },
                {
                  key: 'p',
                  content: t('reviewsView.decidedOf', {
                    decided: r.decided ?? 0,
                    total: r.itemCount,
                  }),
                },
                { key: r.flagged ?? 0, content: r.flagged ?? 0 },
                {
                  key: r.dueAt ?? 0,
                  content: r.dueAt ? (
                    <Inline as="span" space="space.075" alignBlock="center" shouldWrap>
                      {formatLocalDate(r.dueAt)}
                      {r.status !== 'signed' && r.dueAt < now ? (
                        <Pill tone="danger">{t('reviews.overdue')}</Pill>
                      ) : null}
                    </Inline>
                  ) : (
                    <Text color="color.text.subtle">—</Text>
                  ),
                },
                {
                  key: r.signedAt ?? 0,
                  content: r.signedAt ? (
                    formatLocal(r.signedAt)
                  ) : (
                    <Text color="color.text.subtle">—</Text>
                  ),
                },
              ],
            }))}
            rowsPerPage={25}
            defaultPage={1}
          />
        )}
      </Stack>
      <LevelSidePanel
        levels={drawer}
        onBack={() => setDrawer((l) => l.slice(0, -1))}
        onClose={() => setDrawer([])}
      />
    </PageFrame>
  );
}

type Opt = { label: string; value: string };

function CreateReview({
  onCreated,
  onCancel,
}: {
  onCreated: (id: string) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const snaps = useSnapshots();
  const [defaultName] = useState(() =>
    t('reviewsView.defaultName', { month: formatLocalMonth(Date.now()) }),
  );
  const [name, setName] = useState(defaultName);
  const [scope, setScope] = useState<'site' | 'projects' | 'groups'>('site');
  const [ids, setIds] = useState<Opt[]>([]);
  const [base, setBase] = useState<number | null>(null);
  const [compare, setCompare] = useState<number | null>(null);
  const [due, setDue] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [visitedName, setVisitedName] = useState(false);
  const [invalidDate, setInvalidDate] = useState(false);
  const committed = (snaps.data?.snapshots ?? []).filter(
    (s) => s.status === 'complete' || s.status === 'partial',
  );
  const baseSeq = base ?? committed[0]?.seq ?? 0;
  const older = committed.filter((s) => s.seq < baseSeq);
  const projects = useCall<WithSnapshot<ProjectRow[]>>(
    scope === 'projects' && baseSeq ? 'exploreProjects' : null,
    { seq: baseSeq },
  );
  const groups = useCall<WithSnapshot<GroupRow[]>>(
    scope === 'groups' && baseSeq ? 'exploreGroups' : null,
    {
      seq: baseSeq,
    },
  );
  const options: Opt[] =
    scope === 'projects'
      ? (projects.data?.data ?? []).map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))
      : scope === 'groups'
        ? (groups.data?.data ?? []).map((g) => ({ value: g.id, label: g.name }))
        : [];
  const choices = scope === 'projects' ? projects : scope === 'groups' ? groups : null;
  const loading = snaps.loading || Boolean(choices?.loading);
  const blocked = loading || !baseSeq || Boolean(snaps.error || choices?.error);
  const canStart = canStartReview({ name, scope, selected: ids.length });
  const nameError = !name.trim()
    ? t('reviews.giveTheReviewAName')
    : name.length > NAME_MAX_LENGTH
      ? t('form.maxLength', { max: NAME_MAX_LENGTH })
      : '';
  const showName = Boolean(nameError && (visitedName || attempted));
  const scopeError =
    ids.length > 500
      ? t('reviews.maxScope')
      : attempted && !blocked && scope !== 'site' && !ids.length
        ? t(
            scope === 'projects'
              ? 'reviewsView.pickAtLeastOneSpace'
              : 'reviewsView.pickAtLeastOneGroup',
          )
        : '';
  const dueAt = useMemo(() => (due ? expiryEndOfDay(due, timeZone()) : null), [due]);
  const [openedAt] = useState(() => Date.now());
  const past = dueAt !== null && dueAt < openedAt - 86400_000;
  const dirty =
    name !== defaultName ||
    scope !== 'site' ||
    base !== null ||
    compare !== null ||
    !!due ||
    invalidDate;
  const submit = async () => {
    const r = await call<{ id: string; items: number }>('createReview', {
      name: name.trim(),
      scope: { type: scope, ids: ids.map((o) => o.value) },
      baseSeq,
      compareSeq: compare,
      dueAt,
    });
    toast.success(t('reviews.reviewStarted'), t('reviewsView.itemsToReview', { count: r.items }));
    onCreated(r.id);
  };
  return (
    <EditForm
      create
      dirty={dirty}
      onSave={submit}
      onCancel={onCancel}
      invalid={!canStart || past || invalidDate}
      pending={blocked}
      onInvalid={() => setAttempted(true)}
      label={t('reviews.startReview')}
    >
      {snaps.error ? (
        <ErrorState
          title={t('snapshots.snapshotsUnavailable')}
          message={snaps.error}
          retry={snaps.reload}
        />
      ) : !loading && !baseSeq ? (
        <SectionMessage appearance="warning" iconLabel={t('message.warning')}>
          <Text as="p">{t('server.takeASnapshotBeforeStartingA')}</Text>
        </SectionMessage>
      ) : null}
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
              value={name}
              onChange={(e) => setName((e.target as HTMLInputElement).value)}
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
              currentValue={name}
              {...counterText(name, NAME_MAX_LENGTH)}
            />
          </>
        )}
      </FormField>
      <RadioField
        label={t('campaigns.scope')}
        value={scope}
        onChange={(e) => {
          setScope(e.target.value as typeof scope);
          setIds([]);
        }}
        options={[
          {
            name: 'scope',
            value: 'site',
            label: t('reviews.wholeSiteAllSpacesJiraAdmins'),
          },
          { name: 'scope', value: 'projects', label: t('campaigns.selectedSpaces') },
          {
            name: 'scope',
            value: 'groups',
            label: t('reviews.selectedGroupsMembershipReview'),
          },
        ]}
      />
      {choices?.error ? (
        <ErrorState
          title={t('reviews.scopeFailed')}
          message={choices.error}
          retry={choices.reload}
        />
      ) : null}
      {scope !== 'site' ? (
        !choices?.error ? (
          <FormField
            label={
              <>
                {scope === 'projects' ? t('campaigns.spaces') : t('changes.groups')}
                <RequiredAsterisk />
              </>
            }
            helper={scopeError ? undefined : t('reviews.typeToSearchYouCanSelect')}
          >
            {(id, helperId) => (
              <Box data-field-invalid={Boolean(scopeError)}>
                <MultiChoice
                  inputId={id}
                  key={scope}
                  label={scope === 'projects' ? t('campaigns.spaces') : t('changes.groups')}
                  selected={ids}
                  options={options}
                  invalid={Boolean(scopeError)}
                  loading={loading}
                  descriptionId={scopeError ? id + '-error' : helperId}
                  onChange={setIds}
                />
                <Box id={id + '-error'} aria-live="polite">
                  {scopeError ? (
                    <ErrorMessage iconLabel={t('message.error')}>{scopeError}</ErrorMessage>
                  ) : null}
                </Box>
              </Box>
            )}
          </FormField>
        ) : null
      ) : null}
      <FormField label={t('reviews.baseSnapshot')}>
        {(id) => (
          <SnapshotPicker
            inputId={id}
            snapshots={snaps.data?.snapshots ?? []}
            value={base}
            onChange={(v) => {
              if ((v ?? committed[0]?.seq) !== baseSeq) {
                setIds([]);
                setCompare(null);
              }
              setBase(v);
            }}
            size="fill"
          />
        )}
      </FormField>
      <FormField
        label={t('reviews.compareWithOptional')}
        helper={t('reviews.marksItemsAsNewSinceThe')}
      >
        {(id) => (
          <OptionPicker<{ label: string; value: number }>
            aria-label={t('reviews.compareWithOptional')}
            inputId={id}
            options={[
              { label: t('reviews.noComparison'), value: 0 },
              ...older.map((s) => ({
                label: t('reviewsView.snapshotOption', {
                  seq: s.seq,
                  date: formatLocal(s.startedAt),
                }),
                value: s.seq,
              })),
            ]}
            value={
              compare
                ? { label: `#${compare}`, value: compare }
                : { label: t('reviews.noComparison'), value: 0 }
            }
            onChange={(o) => setCompare(o && o.value ? o.value : null)}
          />
        )}
      </FormField>
      <FormField
        label={t('reviews.dueDateOptional')}
        helper={past || invalidDate ? undefined : dateHelper()}
      >
        {(id, helperId) => (
          <DateField
            label={t('reviews.dueDateOptional')}
            id={id}
            describedBy={past || invalidDate ? undefined : helperId}
            value={due}
            onChange={setDue}
            error={past ? t('reviews.datePast') : undefined}
            onInvalidChange={setInvalidDate}
          />
        )}
      </FormField>
      <Text as="p" color="color.text.subtle">
        {t('reviews.reviewersAreJiraAdministratorsKeyPermissions')}
      </Text>
    </EditForm>
  );
}

const DECISIONS: Opt[] = [
  {
    get label() {
      return t('reviews.allDecisions');
    },
    value: '',
  },
  {
    get label() {
      return t('reviews.undecided');
    },
    value: 'none',
  },
  {
    get label() {
      return t('projectReview.keep');
    },
    value: 'keep',
  },
  {
    get label() {
      return t('projectReview.revoke');
    },
    value: 'revoke',
  },
  {
    get label() {
      return t('reviews.exception2');
    },
    value: 'exception',
  },
  {
    get label() {
      return t('reviews.recheck');
    },
    value: 'recheck',
  },
];
const CHANGES: Opt[] = [
  {
    get label() {
      return t('reviews.allItems');
    },
    value: '',
  },
  {
    get label() {
      return t('reviews.newSinceComparison');
    },
    value: 'new',
  },
  {
    get label() {
      return t('reviews.unchanged');
    },
    value: 'unchanged',
  },
  {
    get label() {
      return t('reviews.removedSinceComparison');
    },
    value: 'removed',
  },
];

type AiSuggestion = { priority: 'high' | 'medium' | 'low'; reason: string };

function ReviewDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const { siteUrl, status } = useApp();
  const toast = useToast();
  const r = useCall<ReviewDetail>('getReview', { id });
  // Advanced only: sign-off, hash chain and Verify. Signed reviews stay readable on Standard.
  const chainLocked =
    Boolean(status.data) && status.data?.edition?.features?.signatureChain === false;
  // Advanced only: the evidence pack (PDF button and JSON menu item). The server refuses it on
  // Standard. CSV, PDF, Markdown and JSON exports of the review itself stay available.
  const evidenceLocked =
    Boolean(status.data) && status.data?.edition?.features?.evidencePack === false;
  const [drawer, setDrawer] = useState<DrawerLevel[]>([]);
  const [confirmDialog, confirm] = useConfirm();
  const searchField = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [decision, setDecision] = useState('');
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState<Record<number, AiSuggestion>>({});
  const [suggesting, setSuggesting] = useState(false);
  const { run: exporter, busy: exporting, source: exportSource } = useExporter();
  const d = r.data;
  const signed = d?.review.status === 'signed';
  const hasSuggestions = Object.keys(suggest).length > 0;
  const runPresort = async () => {
    setSuggesting(true);
    try {
      const res = await call<{ suggestions: Record<string, AiSuggestion>; considered: number }>(
        'presortReview',
        { id },
      );
      setSuggest(
        Object.fromEntries(Object.entries(res.suggestions).map(([k, v]) => [Number(k), v])),
      );
      toast.success(t('reviews.aiDone', { count: Object.keys(res.suggestions).length }));
    } catch (e) {
      toast.error(t('reviews.aiFailed'), errorText(e));
    } finally {
      setSuggesting(false);
    }
  };

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rank = (idx: number) => {
      const p = suggest[idx]?.priority;
      return p === 'high' ? 0 : p === 'medium' ? 1 : p === 'low' ? 2 : 3;
    };
    const filtered = (d?.items ?? []).filter(
      (i) =>
        (!decision ||
          (decision === 'none'
            ? !i.decision && i.change !== 'removed'
            : decision === 'recheck'
              ? Boolean(i.recheck)
              : i.decision === decision && !i.recheck)) &&
        (!change || i.change === change) &&
        (!q ||
          `${i.subject.name} ${i.project?.key ?? ''} ${i.groupName ?? ''} ${i.reasons.join(' ')} ${i.note ?? ''}`
            .toLowerCase()
            .includes(q)),
    );
    return Object.keys(suggest).length
      ? filtered.slice().sort((a, b) => rank(a.idx) - rank(b.idx))
      : filtered;
  }, [d, query, decision, change, suggest]);

  const decidable = (d?.items ?? []).filter((i) => i.change !== 'removed');
  const recheck = decidable.filter((i) => i.recheck).length;
  // A decision that must be rechecked counts as still to do, so the review cannot be signed yet.
  const decided = decidable.filter((i) => i.decision && !i.recheck).length;
  const flagged = revokeDecisions(d?.items ?? []).length;
  const pending = decidable.length - decided;

  const filtered = !!(query.trim() || decision || change);
  const clearFilters = () => {
    searchField.current?.focus();
    setQuery('');
    setDecision('');
    setChange('');
  };
  const queue = useDecisionQueue({
    id,
    items,
    filters: JSON.stringify([query, decision, change]),
    disabled: busy || signed || r.loading || !!r.error || suggesting,
    requireKeepNote: d?.requireKeepNote,
    reload: r.reload,
  });

  const openNote = (item: ReviewItem, preset?: 'keep' | 'revoke' | 'exception') => {
    setDrawer([
      {
        key: 'item-' + item.idx,
        title: item.subject.name,
        description: item.project
          ? item.project.key + ' · ' + item.project.name
          : (item.groupName ?? t('reviews.site')),
        content: (
          <ItemDrawer
            item={item}
            preset={preset}
            readOnly={signed}
            requireKeepNote={!!d?.requireKeepNote}
            onSave={async (value, note, expiresAt) => {
              setBusy(true);
              try {
                const result = await call<{
                  changed: number;
                  exceptions?: { granted: number; withdrawn: number };
                }>('decideItems', {
                  id,
                  idxs: [item.idx],
                  decision: value,
                  note,
                  tz: timeZone(),
                  ...(expiresAt ? { expiresAt } : {}),
                });
                if (result?.changed !== 1) throw new Error(t('api.unexpectedResponse'));
                const granted = result.exceptions?.granted;
                const withdrawn = result.exceptions?.withdrawn;
                toast.success(
                  granted
                    ? t('exceptions.registered', { count: granted })
                    : withdrawn
                      ? t('exceptions.withdrawn', { count: withdrawn })
                      : t('reviewsView.decisionsUpdated', { count: 1 }),
                );
                queue.clear();
                setDrawer([]);
                await r.reload();
              } finally {
                setBusy(false);
              }
            }}
            onCancel={() => setDrawer([])}
          />
        ),
      },
    ]);
  };

  const openSign = () =>
    setDrawer([
      {
        key: 'sign',
        title: t('reviews.signOffReview'),
        description: d?.review.name,
        content: (
          <SignDrawer
            detail={d!}
            onSigned={() => {
              setDrawer([]);
              r.reload();
            }}
            onCancel={() => setDrawer([])}
          />
        ),
      },
    ]);

  const openVerify = () =>
    setDrawer([
      {
        key: 'verify',
        title: t('reviews.verifySignatureChain'),
        description: d?.review.name,
        content: (
          <VerifyDrawer
            reviewId={id}
            snapshotSeq={d!.review.baseSeq}
            snapshotHash={d!.base?.contentHash ?? null}
            onClose={() => setDrawer([])}
          />
        ),
      },
    ]);

  const openDelete = () =>
    confirm({
      title: t('reviewsView.deleteReviewTitle', { name: d?.review.name ?? '' }),
      confirmLabel: t('reviews.deleteReview'),
      onConfirm: async () => {
        try {
          await call('deleteReview', { id });
          toast.success(t('reviews.reviewDeleted'));
          onBack();
        } catch (e) {
          toast.error(t('reviews.reviewNotDeleted'), errorText(e));
        }
      },
      body: <Text as="p">{t('reviews.thisDeletesTheDraftReviewAnd')}</Text>,
    });

  const header = (
    <PageHeader
      title={d?.review.name ?? t('exceptions.review')}
      description={
        d
          ? t(d.review.compareSeq ? 'reviewsView.scopeSnapshotVs' : 'reviewsView.scopeSnapshot', {
              scope:
                d.review.scope.type === 'site'
                  ? t('reviews.wholeSite')
                  : t(
                      d.review.scope.type === 'projects'
                        ? 'reviewsView.scopeSpaces'
                        : 'reviewsView.scopeGroups',
                      {
                        labels: `${d.review.scopeLabels.slice(0, 6).join(', ')}${d.review.scopeLabels.length > 6 ? '…' : ''}`,
                      },
                    ),
              seq: d.review.baseSeq,
              compare: d.review.compareSeq ?? 0,
            })
          : undefined
      }
      status={
        d ? <Pill tone={STATUS[d.review.status].tone}>{STATUS[d.review.status].label}</Pill> : null
      }
      breadcrumbs={pageBreadcrumbs([
        { text: t('settings.reviews'), onClick: onBack },
        { text: d?.review.name ?? t('exceptions.review') },
      ])}
      actions={
        <>
          {/* Secondaries → primary last (family header CTA order). Back is breadcrumbs only. */}
          <ExportMenu
            isLoading={exportSource === 'menu'}
            isDisabled={exporting || !d || queue.progress || busy || r.loading || !!r.error}
            onCsv={() =>
              void exporter(t('activity.exportReviewCsv'), () => {
                downloadCsv(reviewFileName(d!, 'csv'), reviewCsv(d!, exportContext(siteUrl)));
                logExport('review-csv', id, d!.limitations?.version);
              })
            }
            onPdf={() =>
              void exporter(t('activity.exportReviewPdf'), async () => {
                downloadPdf(reviewFileName(d!, 'pdf'), await reviewPdf(d!, exportContext(siteUrl)));
                logExport('review-pdf', id, d!.limitations?.version);
              })
            }
            onMarkdown={() =>
              void exporter(t('exportLabel.reviewMarkdown'), () => {
                downloadMarkdown(
                  reviewFileName(d!, 'md'),
                  reviewMarkdown(d!, exportContext(siteUrl)),
                );
                logExport('review-md', id, d!.limitations?.version);
              })
            }
            onJson={() =>
              void exporter(t('exportLabel.reviewJson'), () => {
                downloadJson(
                  jsonFileName(reviewFileName(d!, 'json')),
                  serializeJson(reviewJson(d!, exportContext(siteUrl))),
                );
                logExport('review-json', id, d!.limitations?.version);
              })
            }
            extraItems={
              d?.review.status === 'signed' && !evidenceLocked
                ? [
                    {
                      label: t('reviews.evidencePackJson'),
                      description: t('reviews.advancedSignedReviewWithMethodologyAnd'),
                      onClick: () =>
                        void exporter(t('exportLabel.evidencePackJson'), async () => {
                          const { first, allItems } = await fetchEvidencePack(id);
                          downloadJson(
                            jsonFileName(evidencePackFileName(d.review.name, id)),
                            serializeJson(
                              evidencePackJson(first, allItems, exportContext(siteUrl)),
                            ),
                          );
                          logExport('evidence-pack-json', id, d.limitations?.version);
                        }),
                    },
                  ]
                : undefined
            }
          />
          {signed && !chainLocked ? (
            <Button onClick={openVerify}>{t('reviews.verifySignatureChain')}</Button>
          ) : null}
          {!signed ? (
            <Button
              appearance="subtle"
              onClick={openDelete}
              isDisabled={exporting || !d || queue.progress || busy || r.loading || !!r.error}
            >
              {t('reviews.delete')}
            </Button>
          ) : null}
          {signed && !evidenceLocked ? (
            <ProgressButton
              appearance="primary"
              busy={exportSource === 'evidence'}
              isDisabled={exporting}
              onClick={() =>
                void exporter(
                  t('exportLabel.evidencePack'),
                  async () => {
                    const { first, allItems } = await fetchEvidencePack(id);
                    downloadPdf(
                      evidencePackFileName(d!.review.name, id),
                      await evidencePackPdf(first, allItems, exportContext(siteUrl)),
                    );
                    logExport('evidence-pack', id, d!.limitations?.version);
                  },
                  'evidence',
                )
              }
            >
              {t('reviews.downloadEvidencePack')}
            </ProgressButton>
          ) : !signed ? (
            <Button
              appearance="primary"
              isDisabled={!d || pending > 0 || chainLocked || queue.locked}
              onClick={openSign}
            >
              {t('reviews.signOff')}
            </Button>
          ) : null}
        </>
      }
    />
  );

  if (r.error && !d)
    return (
      <PageFrame header={header}>
        <ErrorState title={t('reviews.reviewUnavailable')} message={r.error} retry={r.reload} />
      </PageFrame>
    );
  if (!d)
    return (
      <PageFrame header={header}>
        <SkeletonRoot>
          <MetricGridPhantom count={4} />
          <FilterBarPhantom controls={3} />
          <SkeletonTable
            columns={[
              t('activity.who'),
              t('reviews.where'),
              t('groups.access'),
              t('projects.why'),
              t('reviews.decision'),
              <ActionsHeader key="a" />,
            ]}
          />
          <Section title={t('reviews.reviewRecord')}>
            <DetailsPhantom
              terms={[
                t('reviewsView.created'),
                t('campaigns.due'),
                t('settings.keyPermissions'),
                t('reviewsView.baseSnapshotHash'),
                t('reviewsView.engineVersion'),
              ]}
            />
          </Section>
        </SkeletonRoot>
      </PageFrame>
    );

  return (
    <PageFrame notice={queue.progress ? undefined : staleNotice(r)} header={header}>
      <Stack space="space.300">
        {chainLocked ? (
          <PlanNote benefit={t(signed ? 'planGate.verify' : 'planGate.signing')} />
        ) : null}
        {signed ? (
          <SectionMessage
            appearance="success"
            iconLabel={t('message.success')}
            title={t('reviewsView.signedBy', {
              name: d.review.signedByName ?? t('people.jiraAdmin'),
            })}
            headingLevel="h2"
          >
            <Stack space="space.200">
              <Text as="p">
                {t('reviewsView.signedLine', {
                  utc: formatUtc(d.review.signedAt),
                  local: formatLocal(d.review.signedAt, d.review.signerTz ?? timeZone()),
                  tz: d.review.signerTz ?? '',
                })}
              </Text>
              <Details
                rows={[
                  [
                    t('reviewsView.evidenceHashSha256'),
                    <Hash key="h" value={d.review.evidenceHash} />,
                  ],
                  [
                    t('reviewsView.snapshotHash', { seq: d.review.baseSeq }),
                    <Hash key="s" value={d.base?.contentHash} />,
                  ],
                  [
                    t('reviews.chain'),
                    d.review.chainSeq != null ? String(d.review.chainSeq) : t('reviews.preChain'),
                  ],
                  [
                    t('reviewsView.previousHash'),
                    d.review.prevReviewHash ? (
                      <Hash key="p" value={d.review.prevReviewHash} />
                    ) : (
                      '—'
                    ),
                  ],
                  [t('reviews.signature'), `v${d.review.signatureVersion ?? 1}`],
                ]}
              />
            </Stack>
          </SectionMessage>
        ) : null}
        {signed ? <RemediationPanel reviewId={id} items={d.items} /> : null}
        <CoverageLimitations coverage={d.coverage} limitations={d.limitations} />
        {recheck && !signed ? (
          <Box
            ref={(node: HTMLDivElement | null) => {
              if (node) node.inert = queue.progress;
            }}
          >
            <SectionMessage
              appearance="warning"
              iconLabel={t('message.warning')}
              title={t('reviews.recheckTitle', { count: recheck })}
              headingLevel="h2"
              actions={
                decision !== 'recheck' ? (
                  <SectionMessageAction
                    onClick={() => {
                      setQuery('');
                      setChange('');
                      setDecision('recheck');
                    }}
                  >
                    {t('reviews.showRecheck')}
                  </SectionMessageAction>
                ) : undefined
              }
            >
              <Text as="p">{t('reviews.recheckBody')}</Text>
            </SectionMessage>
          </Box>
        ) : null}
        <MetricGrid>
          <Metric
            label={t('projectReview.items')}
            value={decidable.length}
            hint={
              d.review.compareSeq
                ? t('reviewsView.newCount', {
                    count: decidable.filter((i) => i.change === 'new').length,
                  })
                : undefined
            }
          />
          <Metric
            label={t('projectReview.decided')}
            value={decided}
            hint={
              pending ? t('reviewsView.toGo', { count: pending }) : t('projectReview.allDecided')
            }
          />
          <Metric
            label={t('projectReview.keep')}
            value={decidable.filter((i) => i.decision === 'keep').length}
          />
          <Metric
            label={t('projectReview.revoke')}
            value={flagged}
            hint={t('reviews.removeManuallyInJira')}
          />
        </MetricGrid>
        {hasSuggestions ? (
          <SectionMessage
            appearance="discovery"
            iconLabel={t('message.discovery')}
            title={t('reviews.aiTitle')}
            headingLevel="h2"
            actions={
              <SectionMessageAction onClick={() => setSuggest({})}>
                {t('reviews.aiClear')}
              </SectionMessageAction>
            }
          >
            <Text as="p">{t('reviews.aiBody')}</Text>
          </SectionMessage>
        ) : null}
        <Box
          ref={(node: HTMLDivElement | null) => {
            if (node) node.inert = queue.progress || busy;
          }}
        >
          <FilterBar>
            <SearchField
              inputRef={searchField}
              value={query}
              onChange={setQuery}
              label={t('reviews.searchPeopleSpacesPathsNotes')}
            />
            {(
              [
                [t('reviews.decision'), DECISIONS, decision, setDecision],
                ...(d.review.compareSeq ? [[t('changes.change'), CHANGES, change, setChange]] : []),
              ] as Array<[string, Opt[], string, (v: string) => void]>
            ).map(([label, opts, value, set]) => (
              <FilterSelect<Opt>
                key={label}
                label={label}
                options={opts}
                value={opts.find((o) => o.value === value)}
                onChange={(o) => set(o?.value ?? '')}
                size="narrow"
              />
            ))}
            {!signed && !chainLocked ? (
              <ProgressButton
                busy={suggesting}
                isDisabled={queue.locked || !decidable.some((i) => !i.decision)}
                onClick={() => void runPresort()}
              >
                {t('reviews.aiSuggest')}
              </ProgressButton>
            ) : null}
            <Button
              appearance="subtle"
              data-ar-reserve-reset={filtered && !items.length ? 'true' : undefined}
              isDisabled={!filtered || !items.length}
              onClick={clearFilters}
            >
              {t('table.filter.clear')}
            </Button>
          </FilterBar>
        </Box>
        <DynamicTable
          caption={t('projectReview.items')}
          beforeRows={signed ? undefined : queue.toolbar}
          head={{
            cells: [
              { key: 'who', content: t('activity.who'), isSortable: true },
              {
                key: 'where',
                content: d.review.scope.type === 'groups' ? t('groups.group') : t('reviews.where'),
                isSortable: true,
              },
              { key: 'access', content: t('groups.access') },
              { key: 'why', content: t('projects.why') },
              { key: 'decision', content: t('reviews.decision'), isSortable: true },
              ...(!signed ? [{ key: 'actions', content: <ActionsHeader /> }] : []),
            ],
          }}
          rows={items.map((i) => ({
            key: String(i.idx),
            cells: [
              {
                key: i.subject.name.toLowerCase(),
                content: (
                  <Stack as="span" space="space.200">
                    <Inline as="span" alignBlock="center" shouldWrap>
                      {!signed ? queue.checkbox(i) : null}
                      <SubjectCell
                        subject={i.subject}
                        compact
                        onSelect={signed && i.change !== 'removed' ? () => openNote(i) : undefined}
                      />
                    </Inline>
                    {i.change === 'new' ? (
                      <Pill tone="info">{t('reviews.new')}</Pill>
                    ) : i.change === 'removed' ? (
                      <Pill tone="neutral">{t('reviews.removedSinceComparison')}</Pill>
                    ) : null}
                  </Stack>
                ),
              },
              {
                key: i.project?.key ?? i.groupName ?? 'site',
                content: i.project ? (
                  <Text weight="bold">{i.project.key}</Text>
                ) : (
                  (i.groupName ?? t('reviews.site'))
                ),
              },
              { key: 'access', content: i.permissions.map(permissionLabel).join(', ') },
              {
                key: 'why',
                content: (
                  <Stack as="span" space="space.050">
                    <WrapAnywhere>
                      <Text color="color.text.subtle">
                        {trPath(i.reasons[0])}
                        {i.reasons.length > 1 ? ` (+${i.reasons.length - 1})` : ''}
                      </Text>
                    </WrapAnywhere>
                    {suggest[i.idx] ? (
                      <Inline as="span" space="space.100" alignBlock="center" shouldWrap>
                        <Pill tone={suggest[i.idx].priority === 'high' ? 'danger' : 'discovery'}>
                          {t(`reviews.aiPriority.${suggest[i.idx].priority}` as MessageKey)}
                        </Pill>
                        <Text color="color.text.subtle">{suggest[i.idx].reason}</Text>
                      </Inline>
                    ) : null}
                  </Stack>
                ),
              },
              {
                key: i.decision ?? '',
                content:
                  i.change === 'removed' ? (
                    <Text color="color.text.subtle">—</Text>
                  ) : (
                    <Stack as="span" space="space.200">
                      {i.recheck ? (
                        <>
                          <Pill tone="warning">{t('reviews.recheck')}</Pill>
                          <Text color="color.text.subtle">
                            {recheckDetail(i.decision, i.recheck.currentPermissions)}
                          </Text>
                        </>
                      ) : i.decision === 'keep' ? (
                        <Pill tone="success">{t('projectReview.keep')}</Pill>
                      ) : i.decision === 'revoke' ? (
                        <Pill tone="danger">{t('projectReview.revoke')}</Pill>
                      ) : i.decision === 'exception' ? (
                        <Stack as="span" space="space.050">
                          <Pill tone="warning">{t('reviews.exception2')}</Pill>
                          {i.expiresAt ? (
                            <Text color="color.text.subtle">
                              {t('reviews.expiresOn')} · {formatLocal(i.expiresAt)}
                            </Text>
                          ) : null}
                        </Stack>
                      ) : i.reasons.includes('Exception expired') ? (
                        <Pill tone="danger">{t('reviews.exceptionExpired')}</Pill>
                      ) : (
                        <Pill>{t('reviews.undecided')}</Pill>
                      )}
                      {i.note ? (
                        <WrapAnywhere>
                          <Text color="color.text.subtle">“{i.note}”</Text>
                        </WrapAnywhere>
                      ) : null}
                    </Stack>
                  ),
              },
              ...(!signed
                ? [
                    {
                      key: 'actions',
                      content:
                        i.change === 'removed' ? null : (
                          <RowActions
                            name={i.subject.name}
                            items={[
                              {
                                label: t('projectReview.keep'),
                                disabled: queue.locked,
                                onClick: () => openNote(i, 'keep'),
                              },
                              {
                                label: t('queue.mark'),
                                disabled: queue.locked,
                                onClick: () => openNote(i, 'revoke'),
                              },
                              {
                                label: t('reviews.exception'),
                                disabled: queue.locked,
                                onClick: () => openNote(i, 'exception'),
                              },
                              {
                                label: t('reviews.note'),
                                disabled: queue.locked,
                                onClick: () => openNote(i),
                              },
                            ]}
                          />
                        ),
                    },
                  ]
                : []),
            ],
          }))}
          rowsPerPage={50}
          defaultPage={1}
          emptyView={
            <div data-ar-results="">
              <EmptyState
                headingLevel={2}
                headingSize="xsmall"
                header={t('queue.none')}
                description={
                  filtered && d.items.length
                    ? t('queue.remaining', { count: d.items.length })
                    : t('reviews.noItemsMatch')
                }
                primaryAction={
                  filtered ? (
                    <Button onClick={clearFilters}>{t('table.filter.clear')}</Button>
                  ) : undefined
                }
              />
            </div>
          }
        />
        <Section title={t('reviews.reviewRecord')}>
          <Details
            rows={[
              [
                t('reviewsView.created'),
                t('reviewsView.dateByName', {
                  date: formatLocal(d.review.createdAt),
                  name: d.review.createdByName ?? t('people.jiraAdmin'),
                }),
              ],
              [t('campaigns.due'), d.review.dueAt ? formatLocal(d.review.dueAt) : '—'],
              [
                t('settings.keyPermissions'),
                d.review.keyPermissions.map(permissionLabel).join(', '),
              ],
              [t('reviewsView.baseSnapshotHash'), <Hash key="b" value={d.base?.contentHash} />],
              [t('reviewsView.engineVersion'), d.review.engineVersion],
            ]}
          />
        </Section>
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

function ItemDrawer({
  item,
  preset,
  requireKeepNote,
  readOnly,
  onSave,
  onCancel,
}: {
  item: ReviewItem;
  preset?: 'keep' | 'revoke' | 'exception';
  requireKeepNote: boolean;
  readOnly: boolean;
  onSave: (
    decision: 'keep' | 'revoke' | 'exception' | null,
    note: string,
    expiresAt?: string | null,
  ) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState<'keep' | 'revoke' | 'exception' | null>(
    preset ?? item.decision,
  );
  const [note, setNote] = useState(item.note ?? '');
  const originalDate = asLocalDate(item.expiresAt, timeZone());
  const [expiresOn, setExpiresOn] = useState(originalDate);
  const [invalidDate, setInvalidDate] = useState(false);
  const badDate = useMemo(
    () => (value === 'exception' ? expiryError(expiresOn) : ''),
    [value, expiresOn],
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needsJustification =
    value === 'revoke' || value === 'exception' || (value === 'keep' && requireKeepNote);
  const showNoteError =
    (needsJustification && note.trim().length > 0 && note.trim().length < 10) ||
    note.length > NOTE_MAX_LENGTH;
  const primaryLabel =
    value === 'exception'
      ? t('reviews.grantException')
      : value === 'revoke'
        ? t('queue.mark')
        : t('settings.save');
  const dirty =
    !readOnly &&
    (value !== (preset ?? item.decision) ||
      note !== (item.note ?? '') ||
      expiresOn !== originalDate ||
      invalidDate);
  const changed =
    !!(value && item.recheck) ||
    value !== item.decision ||
    note.trim() !== (item.note ?? '').trim() ||
    (value === 'exception' && expiresOn !== originalDate);
  const canSave =
    changed &&
    (!needsJustification || note.trim().length >= 10) &&
    (value !== 'exception' || (!invalidDate && !badDate)) &&
    isDecisionChangeValid(
      { ...item, decision: value && item.recheck ? null : item.decision },
      { value, note, expiresOn },
    );
  const submit = async () => {
    if (!canSave || busy) return;
    setError('');
    setBusy(true);
    try {
      await onSave(value, note.trim(), value === 'exception' ? expiresOn : null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = usePanelDraft({ dirty, busy, save: canSave ? submit : undefined }, onCancel);
  useEffect(() => setError(''), [note, value, expiresOn]);
  return (
    <>
      <DrawerBody>
        <SubjectCell subject={item.subject} />
        <Details
          rows={[
            [t('groups.access'), item.permissions.map(permissionLabel).join(', ')],
            [
              t('projectReview.decided'),
              item.decidedAt
                ? t('reviewsView.dateByName', {
                    date: formatLocal(item.decidedAt),
                    name: item.decidedByName ?? t('people.jiraAdmin'),
                  })
                : '—',
            ],
          ]}
        />
        <Section title={t('projects.why')}>
          <PathList paths={item.reasons} />
        </Section>
        {readOnly ? (
          item.note ? (
            <Text as="p">“{item.note}”</Text>
          ) : null
        ) : (
          <Box
            ref={(node: HTMLDivElement | null) => {
              if (node) node.inert = busy;
            }}
          >
            <Stack space="space.150">
              <Text as="p">{t('queue.effect')}</Text>
              {needsJustification ? <RequiredLegend /> : null}
              {item.recheck ? (
                <Text as="p">{recheckDetail(item.decision, item.recheck.currentPermissions)}</Text>
              ) : null}
              <RadioField
                label={t('reviews.decision')}
                value={value ?? ''}
                onChange={(e) => setValue((e.target.value || null) as typeof value)}
                options={[
                  {
                    name: 'decision',
                    value: 'keep',
                    label: t('reviews.keepThisAccessIsStillNeeded'),
                  },
                  {
                    name: 'decision',
                    value: 'revoke',
                    label: t('queue.mark'),
                  },
                  {
                    name: 'decision',
                    value: 'exception',
                    label: t('reviews.exceptionKeepWithJustificationAndExpiry'),
                  },
                  { name: 'decision', value: '', label: t('reviews.undecided') },
                ]}
              />
              <FormField
                label={
                  <>
                    {t('reviews.justification')}
                    {needsJustification ? <RequiredAsterisk /> : null}
                  </>
                }
                helper={
                  needsJustification
                    ? t('reviews.requiredAtLeast10CharactersBecomes')
                    : t('reviews.optionalNotesBecomePartOfThe')
                }
              >
                {(fid, helperId) => (
                  <>
                    <Textarea
                      id={fid}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      resize="vertical"
                      isRequired={needsJustification}
                      isInvalid={showNoteError}
                      aria-invalid={showNoteError}
                      aria-describedby={`${helperId} ${fid}-character-counter`}
                    />
                    <CharacterCounter
                      inputId={fid}
                      maxCharacters={NOTE_MAX_LENGTH}
                      currentValue={note}
                      {...counterText(note, NOTE_MAX_LENGTH)}
                    />
                  </>
                )}
              </FormField>
              {value === 'exception' ? (
                <FormField
                  label={
                    <>
                      {t('reviews.expiresOn')}
                      <RequiredAsterisk />
                    </>
                  }
                  helper={t('reviewsView.expiresHelper', {
                    dateHelper: dateHelper(),
                    registered: t('exceptions.registeredOnSave'),
                  })}
                >
                  {(fid, helperId) => (
                    <>
                      <DateField
                        required
                        label={t('reviews.expiresOn')}
                        id={fid}
                        describedBy={badDate ? helperId + ' ' + fid + '-error' : helperId}
                        value={expiresOn}
                        onChange={setExpiresOn}
                        onInvalidChange={setInvalidDate}
                      />
                      {badDate ? (
                        <Box id={fid + '-error'}>
                          <ErrorMessage iconLabel={t('message.error')}>{badDate}</ErrorMessage>
                        </Box>
                      ) : null}
                    </>
                  )}
                </FormField>
              ) : null}
              {/* R-9.4: the save error sits under the fields, next to the pinned Save. */}
              {error ? (
                <SectionMessage appearance="error" iconLabel={t('message.error')}>
                  <Text as="p">{error}</Text>
                </SectionMessage>
              ) : null}
            </Stack>
          </Box>
        )}
      </DrawerBody>
      {readOnly ? null : (
        <DrawerFooter onCancel={cancel} disabled={busy}>
          <ProgressButton
            appearance="primary"
            isDisabled={!canSave || busy}
            busy={busy}
            onClick={() => void submit()}
          >
            {primaryLabel}
          </ProgressButton>
        </DrawerFooter>
      )}
    </>
  );
}

const REMEDIATION_LOZENGE: Record<
  RemediationStatus,
  { readonly label: string; tone: 'neutral' | 'info' | 'success' | 'danger' | 'warning' }
> = {
  pending: {
    get label() {
      return t('reviewsView.remediationPending');
    },
    tone: 'info',
  },
  verified: {
    get label() {
      return t('reviews.verified');
    },
    tone: 'success',
  },
  still_present: {
    get label() {
      return t('planGate.sample.stillPresent');
    },
    tone: 'danger',
  },
  inconclusive: {
    get label() {
      return t('reviewsView.remediationInconclusive');
    },
    tone: 'neutral',
  },
  accepted: {
    get label() {
      return t('reviewsView.remediationAccepted');
    },
    tone: 'warning',
  },
  untracked: {
    get label() {
      return t('reviewsView.remediationUntracked');
    },
    tone: 'neutral',
  },
};

/** Made-up rows for the locked Remediation panel (never real review data). */
function RemediationSample() {
  const rows: Array<[string, string, 'success' | 'info' | 'danger', number]> = [
    [t('planGate.sample.subject1'), t('planGate.sample.verified'), 'success', 12],
    [t('planGate.sample.subject2'), t('planGate.sample.pending'), 'info', 12],
    [t('planGate.sample.subject3'), t('planGate.sample.stillPresent'), 'danger', 12],
  ];
  return (
    <Stack space="space.200">
      <ProgressBar value={1 / 3} />
      <Text color="color.text.subtle">
        {t('planGate.sample.closedOf', { closed: 1, total: 3 })}
      </Text>
      <DynamicTable
        head={{
          cells: [
            { key: 'who', content: t('planGate.sample.colSubject') },
            { key: 'status', content: t('planGate.sample.colStatus') },
            { key: 'snap', content: t('planGate.sample.colSnapshot') },
          ],
        }}
        rows={rows.map(([who, label, tone, seq]) => ({
          key: who,
          cells: [
            { key: 'w', content: who },
            { key: 's', content: <Pill tone={tone}>{label}</Pill> },
            { key: 'c', content: `#${seq}` },
          ],
        }))}
      />
    </Stack>
  );
}

function RemediationPanel({ reviewId, items }: { reviewId: string; items: ReviewItem[] }) {
  const rem = useCall<{
    gated: boolean;
    rows: RemediationRow[];
    summary: { verified: number; total: number; open: number };
  }>('listRemediation', { reviewId });
  // Same source as the "Revoke" summary card: the review's own Revoke decisions. Verification
  // rows (Advanced) only add a status to each entry.
  const { entries, closed, total, untracked } = deriveRemediation(items, rem.data?.rows);
  const gated = rem.data?.gated ?? false;
  const description = gated
    ? t('reviewsView.remediationDescriptionGated')
    : t('reviewsView.remediationDescription');

  if (!total) {
    if (gated) {
      return (
        <Section
          title={t('reviews.remediation')}
          description={t('reviews.whetherRevokeDecisionsDisappearedInA')}
        >
          <PlanGate locked benefit={t('planGate.remediation')}>
            <RemediationSample />
          </PlanGate>
        </Section>
      );
    }
    return (
      <Section title={t('reviews.remediation')}>
        <Text as="p" color="color.text.subtle">
          {t('reviews.noRevokeDecisionsInThisReview')}
        </Text>
      </Section>
    );
  }
  if (rem.error && !rem.data) {
    // R-10.13: a failed load is an error with retry, never an empty result.
    return (
      <Section title={t('reviews.remediation')} description={description}>
        <ErrorState
          title={t('reviews.remediationUnavailable')}
          message={rem.error}
          retry={() => void rem.reload()}
        />
      </Section>
    );
  }
  if (!rem.data) {
    return (
      <Section title={t('reviews.remediation')} description={description}>
        <SkeletonRoot>
          <Phantom height={8} radius="full" />
          {/* Gating is only known after the load; Advanced (the default) has the snapshot column. */}
          <SkeletonTable
            columns={[
              t('exceptions.subject'),
              t('reviews.where'),
              t('groups.access'),
              t('campaigns.status'),
              t('reviews.checkedInSnapshot'),
            ]}
            rows={3}
          />
        </SkeletonRoot>
      </Section>
    );
  }
  return (
    <Section title={t('reviews.remediation')} description={description}>
      <Stack space="space.200">
        {!gated && untracked < total ? (
          <>
            <ProgressBar
              value={total ? closed / total : 0}
              ariaLabel={t('reviews.remediationProgress')}
            />
            <Text color="color.text.subtle">
              {t('reviewsView.revocationsClosed', { closed, total })}
            </Text>
          </>
        ) : (
          <Text color="color.text.subtle">
            {t('reviewsView.revocationsToRemove', { count: total })}
          </Text>
        )}
        {!gated && untracked ? (
          <Text as="p" color="color.text.subtle">
            {untracked === total && total > 1
              ? t('reviewsView.untrackedAll')
              : t('reviewsView.untrackedSome', { count: untracked })}
          </Text>
        ) : null}
        <DynamicTable
          head={{
            cells: [
              { key: 'who', content: t('exceptions.subject') },
              { key: 'where', content: t('reviews.where') },
              { key: 'access', content: t('groups.access') },
              { key: 'status', content: t('campaigns.status') },
              ...(gated ? [] : [{ key: 'snap', content: t('reviews.checkedInSnapshot') }]),
            ],
          }}
          rows={entries.map((e) => {
            const { label, tone } = REMEDIATION_LOZENGE[e.status];
            return {
              key: String(e.item.idx),
              cells: [
                { key: 'w', content: <SubjectCell subject={e.item.subject} compact /> },
                {
                  key: 'p',
                  content: e.item.project ? (
                    <Text weight="bold">{e.item.project.key}</Text>
                  ) : (
                    (e.item.groupName ?? t('reviews.site'))
                  ),
                },
                { key: 'a', content: e.item.permissions.map(permissionLabel).join(', ') },
                {
                  key: 's',
                  content: (
                    <Stack as="span" space="space.200">
                      <Pill tone={tone}>
                        {e.status === 'verified' && e.verifiedSeq
                          ? t('reviewsView.verifiedSeq', { seq: e.verifiedSeq })
                          : label}
                      </Pill>
                      {e.detail && e.checkCount >= 3 ? (
                        <Text color="color.text.subtle">{trServer(e.detail)}</Text>
                      ) : null}
                    </Stack>
                  ),
                },
                ...(gated
                  ? []
                  : [{ key: 'c', content: e.checkedSeq != null ? `#${e.checkedSeq}` : '—' }]),
              ],
            };
          })}
          rowsPerPage={25}
          defaultPage={1}
        />
        {gated ? <PlanNote benefit={t('planGate.remediation')} /> : null}
      </Stack>
    </Section>
  );
}

type VerifyJob = {
  id: string;
  status: 'pending' | 'running' | 'ok' | 'mismatch' | 'purged' | 'error';
  expectedHash: string | null;
  actualHash: string | null;
  error: string | null;
};

type ChainVerifyResult = {
  ok: boolean;
  length: number;
  brokenAt?: number;
  reason?: string;
  links: Array<{ chainSeq: number; id: string; ok: boolean; reason?: string }>;
};

function VerifyChainPanel({ onDone }: { onDone: () => void }) {
  const [result, setResult] = useState<ChainVerifyResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const run = async () => {
    setError('');
    setBusy(true);
    try {
      setResult(await call<ChainVerifyResult>('verifyChain', {}));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run();
  }, []);
  return (
    <>
      <DrawerBody>
        {error ? (
          <ErrorState
            title={t('reviews.chainCouldNotBeVerified')}
            message={error}
            retry={() => void run()}
          />
        ) : busy || !result ? (
          // Mirrors the loaded result: status lozenge, then the chain table (R-10.1, R-10.8).
          <SkeletonRoot>
            <Phantom width={120} height={20} radius="full" />
            <SkeletonTable
              columns={[t('reviews.chain'), t('campaigns.status'), t('activity.detail')]}
              rows={3}
            />
          </SkeletonRoot>
        ) : (
          <Stack space="space.200">
            <Pill tone={result.ok ? 'success' : 'danger'}>
              {result.ok
                ? t('reviewsView.chainIntact', { count: result.length })
                : t('reviewsView.chainBroken', { seq: result.brokenAt ?? '?' })}
            </Pill>
            {!result.ok && result.reason ? (
              <SectionMessage appearance="error" iconLabel={t('message.error')}>
                <Text as="p">{trServer(result.reason)}</Text>
              </SectionMessage>
            ) : null}
            {result.length ? (
              <DynamicTable
                head={{
                  cells: [
                    { key: 'seq', content: t('reviews.chain') },
                    { key: 'ok', content: t('campaigns.status') },
                    { key: 'reason', content: t('activity.detail') },
                  ],
                }}
                rows={result.links.map((l) => ({
                  key: String(l.chainSeq),
                  cells: [
                    { key: l.chainSeq, content: String(l.chainSeq) },
                    {
                      key: l.ok ? 'ok' : 'bad',
                      content: (
                        <Pill tone={l.ok ? 'success' : 'danger'}>
                          {l.ok ? t('reviews.ok') : t('reviews.break')}
                        </Pill>
                      ),
                    },
                    {
                      key: l.reason ?? '',
                      content: l.reason ?? <Text color="color.text.subtle">—</Text>,
                    },
                  ],
                }))}
                rowsPerPage={50}
                defaultPage={1}
              />
            ) : (
              <Text as="p" color="color.text.subtle">
                {t('reviews.noChainedSignaturesYet')}
              </Text>
            )}
          </Stack>
        )}
      </DrawerBody>
      <DrawerFooter>
        <Button appearance="primary" onClick={onDone}>
          {t('adminNav.close')}
        </Button>
      </DrawerFooter>
    </>
  );
}

function VerifyDrawer({
  reviewId,
  snapshotSeq,
  snapshotHash,
  onClose,
}: {
  reviewId: string;
  snapshotSeq: number;
  snapshotHash: string | null;
  onClose: () => void;
}) {
  const [sig, setSig] = useState<{
    ok: boolean;
    signatureVersion: number;
    evidenceHash: string | null;
    recomputed: string;
  } | null>(null);
  const [sigError, setSigError] = useState('');
  const [job, setJob] = useState<VerifyJob | null>(null);
  const [deepError, setDeepError] = useState('');
  const [polling, setPolling] = useState(false);
  const starting = useRef(false);

  const checkSignature = async () => {
    setSigError('');
    try {
      const v = await call<{
        ok: boolean;
        signatureVersion: number;
        evidenceHash: string | null;
        recomputed: string;
      }>('verifyReview', { id: reviewId });
      setSig(v);
    } catch (e) {
      setSigError(errorText(e));
    }
  };

  useEffect(() => {
    void checkSignature();
  }, [reviewId]);

  useEffect(() => {
    if (!polling || !job?.id) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void call<VerifyJob>('getVerifyJob', { jobId: job.id })
        .then((result) => {
          if (cancelled) return;
          if (
            !result ||
            result.id !== job.id ||
            !['ok', 'mismatch', 'purged', 'error', 'pending', 'running'].includes(result.status)
          ) {
            throw new Error(t('api.unexpectedResponse'));
          }
          setJob(result);
          if (result.status === 'error') setDeepError(errorText(result.error));
          if (result.status !== 'pending' && result.status !== 'running') setPolling(false);
        })
        .catch((e) => {
          if (cancelled) return;
          setDeepError(errorText(e));
          setPolling(false);
        });
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [polling, job]);

  const startDeep = async () => {
    if (starting.current || polling) return;
    setDeepError('');
    setPolling(true);
    // An interrupted status read leaves a live job. Retry the read rather
    // than creating another verification and audit event.
    if (job?.status === 'pending' || job?.status === 'running') return;
    starting.current = true;
    setJob(null);
    try {
      const r = await call<{ jobId: string }>('startSnapshotVerify', { reviewId });
      if (!r?.jobId) throw new Error(t('api.unexpectedResponse'));
      setJob({
        id: r.jobId,
        status: 'pending',
        expectedHash: snapshotHash,
        actualHash: null,
        error: null,
      });
    } catch (e) {
      setDeepError(errorText(e));
      setPolling(false);
    } finally {
      starting.current = false;
    }
  };

  return (
    <>
      <DrawerBody>
        <Section title={t('reviews.signature')}>
          {sigError ? (
            <ErrorState
              title={t('reviews.signatureCouldNotBeChecked')}
              message={sigError}
              retry={() => void checkSignature()}
            />
          ) : !sig ? (
            <SkeletonRoot>
              <Phantom width={80} height={16} />
              <DetailsPhantom
                terms={[
                  t('reviewsView.signatureVersion'),
                  t('reviewsView.storedHash'),
                  t('reviewsView.recomputed'),
                ]}
              />
            </SkeletonRoot>
          ) : (
            <Stack space="space.200">
              <Pill tone={sig.ok ? 'success' : 'danger'}>
                {sig.ok ? t('reviews.verified') : t('reviews.mismatch')}
              </Pill>
              <Details
                rows={[
                  [t('reviewsView.signatureVersion'), String(sig.signatureVersion)],
                  [t('reviewsView.storedHash'), <Hash key="sh" value={sig.evidenceHash} />],
                  [t('reviewsView.recomputed'), <Hash key="rh" value={sig.recomputed} />],
                ]}
              />
              {!sig.ok ? (
                <SectionMessage appearance="error" iconLabel={t('message.error')}>
                  <Text as="p">{t('reviews.storedRecordsNoLongerMatchThe')}</Text>
                </SectionMessage>
              ) : null}
            </Stack>
          )}
        </Section>
        <Section title={t('reviews.snapshotIntegrity')}>
          <Text as="p" color="color.text.subtle">
            {t('reviewsView.recomputesHash', { seq: snapshotSeq })}
          </Text>
          {/* Default appearance: the footer already holds the panel's one primary (Done). */}
          {!job && !deepError ? (
            <ProgressButton isDisabled={polling} busy={polling} onClick={() => void startDeep()}>
              {t('reviews.checkSnapshotIntegrity')}
            </ProgressButton>
          ) : null}
          {polling ? (
            <Stack space="space.200">
              <ProgressBar isIndeterminate ariaLabel={t('reviews.checkingSnapshotFacts')} />
              <Box role="status">
                <Text color="color.text.subtle">{t('reviews.checkingSnapshotFacts')}</Text>
              </Box>
            </Stack>
          ) : null}
          {deepError ? (
            <ErrorState
              title={t('reviews.snapshotIntegrityCouldNotBeChecked')}
              message={deepError}
              retry={() => void startDeep()}
            />
          ) : null}
          {job?.status === 'purged' ? (
            <SectionMessage appearance="warning" iconLabel={t('message.warning')}>
              <Text as="p">{t('reviews.snapshotDataWasDeletedByRetention')}</Text>
            </SectionMessage>
          ) : null}
          {job && (job.status === 'ok' || job.status === 'mismatch') ? (
            <Stack space="space.200">
              <Pill tone={job.status === 'ok' ? 'success' : 'danger'}>
                {job.status === 'ok' ? t('reviews.verified') : t('reviews.mismatch')}
              </Pill>
              <Details
                rows={[
                  [t('reviewsView.expected'), <Hash key="eh" value={job.expectedHash} />],
                  [t('reviewsView.actual'), <Hash key="ah" value={job.actualHash} />],
                ]}
              />
              {job.status === 'mismatch' ? (
                <SectionMessage appearance="error" iconLabel={t('message.error')}>
                  <Text as="p">{t('reviews.recomputedSnapshotHashDoesNotMatch')}</Text>
                </SectionMessage>
              ) : null}
            </Stack>
          ) : null}
        </Section>
      </DrawerBody>
      <DrawerFooter>
        <Button appearance="primary" onClick={onClose}>
          {t('getStarted.done')}
        </Button>
      </DrawerFooter>
    </>
  );
}

function SignDrawer({
  detail,
  onSigned,
  onCancel,
}: {
  detail: ReviewDetail;
  onSigned: () => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const [attest, setAttest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const validationId = useId();
  const checkbox = useRef<HTMLInputElement | null>(null);
  const [missing, setMissing] = useState(false);
  const signing = useRef(false);
  const cancel = usePanelDraft({ dirty: false, busy }, onCancel);
  const items = detail.items.filter((i) => i.change !== 'removed');
  const sign = async () => {
    if (signing.current) return;
    if (!attest) {
      setMissing(true);
      requestAnimationFrame(() => checkbox.current?.focus());
      return;
    }
    signing.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await call<{ evidenceHash: string; signedAt: number }>('signReview', {
        id: detail.review.id,
        attest: true,
        tz: timeZone(),
      });
      toast.success(
        t('reviews.reviewSigned'),
        t('reviewsView.evidenceHashToast', { hash: r.evidenceHash.slice(0, 16) }),
      );
      onSigned();
    } catch (e) {
      const reason = errorText(e);
      setError(reason === t('api.somethingWentWrong') ? t('errors.save') : reason);
    } finally {
      signing.current = false;
      setBusy(false);
    }
  };
  const feedback = error ? (
    <Box role="alert">
      <SectionMessage appearance="error" iconLabel={t('message.error')}>
        <Text as="p">{error}</Text>
      </SectionMessage>
    </Box>
  ) : undefined;
  return (
    <>
      <DrawerBody>
        <Details
          rows={[
            [t('projectReview.items'), String(items.length)],
            [t('projectReview.keep'), String(items.filter((i) => i.decision === 'keep').length)],
            [
              t('projectReview.revoke'),
              String(items.filter((i) => i.decision === 'revoke').length),
            ],
            [
              t('reviews.exception2'),
              String(items.filter((i) => i.decision === 'exception').length),
            ],
            [t('reviewsView.signedAt'), t('reviewsView.signedAtNow', { tz: timeZone() })],
          ]}
        />
        <Text as="p" color="color.text.subtle">
          {t('reviews.signingLocksTheReviewSignatureV2')}
        </Text>
        <RequiredLegend />
        <Box>
          <Checkbox
            ref={checkbox}
            isChecked={attest}
            isRequired
            isDisabled={busy}
            isInvalid={missing}
            aria-invalid={missing}
            aria-describedby={missing ? validationId : undefined}
            onChange={(e) => {
              setMissing(false);
              setError('');
              setAttest(e.target.checked);
            }}
            label={t('reviewsView.attestation')}
          />
          <Box id={validationId} aria-live="polite">
            {missing ? (
              <ErrorMessage iconLabel={t('message.error')}>
                {t('reviews.checkAttestation')}
              </ErrorMessage>
            ) : null}
          </Box>
        </Box>
      </DrawerBody>
      <DrawerFooter onCancel={cancel} disabled={busy} feedback={feedback}>
        <ProgressButton
          appearance="primary"
          isDisabled={busy}
          busy={busy}
          onClick={() => void sign()}
        >
          {t('reviews.signOff')}
        </ProgressButton>
      </DrawerFooter>
    </>
  );
}
