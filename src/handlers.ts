import Resolver from '@forge/resolver';
import { InvocationError, InvocationErrorCode, type AsyncEvent } from '@forge/events';
import { assertJiraAdmin, ForbiddenError } from './lib/auth';
import { assertProjectAdminister, assignmentAccess, isJiraAdmin } from './lib/projectAuth';
import { push, type CollectEvent } from './lib/queue';
import { ensureMigrated, runMigrations } from './db/migrations';
import { resetSqlRequestCount, sqlRequestCount, sqlRequestMillis } from './db/sqlCount';
import { purgeNotices } from './db/notices';
import { failStale, purgeAudit } from './db/snapshots';
import { getSettings } from './db/settings';
import {
  runSpikeResolver,
  spikeAllowed,
  spikeEnabled,
  spikeOnInstall,
  spikeOnTick,
  spikeProbe,
  spikeSelfTest,
} from './spike';
import { listProjectsAsUser } from './ui/projects';
import {
  bumpGate,
  clearGateMemo,
  isMissingKvTable,
  loadGate,
  readGateMemo,
  refreshGate,
  shouldFastPath,
  writeGateMemo,
} from './collector/gate';
import { runCollectStep, scheduledTick } from './collector/run';
import { runPrivacyReport } from './privacy';
import * as svc from './api/service';
import { auditChanges, securityLevels, sharedItems } from './lib/exposure';
import { findOpenAssignmentForProject } from './db/campaigns';
import { errInfo, isInvocationLimitReachedError } from './lib/errors';
import { withLogContext } from './lib/logContext';
import { resumeDeferredEvents } from './collector/deferred';
import { withResolverBudget, type Phase } from './lib/budget';
import {
  backgroundEdition,
  decideForInvocation,
  rememberInactiveLicense,
  setEditionOverride,
} from './api/edition';
import { effectiveSchedule, REQUIRES_ADVANCED, type EditionLicense } from './domain/edition';
import { isLicensed, UNLICENSED_MESSAGE } from './domain/license';

// ---------- UI resolver (jira:adminPage) ----------
const resolver = new Resolver();

type Ctx = {
  accountId: string;
  environmentType?: string;
  license?: EditionLicense | null;
  edition: Awaited<ReturnType<typeof decideForInvocation>>;
};
type Handler = (payload: any, ctx: Ctx) => Promise<unknown>;

/**
 * Every resolver: migrations applied, caller verified as Jira admin (accountId from the
 * server-side context), payload validated inside the handler. Errors become { ok: false }.
 */
function def(name: string, fn: Handler) {
  resolver.define(name, ({ payload, context }) =>
    withLogContext(context, async () => {
      const started = Date.now();
      const phase: Phase = { at: 'auth' };
      try {
        const license = (context as { license?: EditionLicense | null }).license ?? null;
        if (!isLicensed({ license })) {
          await rememberInactiveLicense(license);
          return { ok: false, error: UNLICENSED_MESSAGE };
        }
        const accountId = (context as { accountId?: string }).accountId ?? '';
        const environmentType = (context as { environmentType?: string }).environmentType;
        const work = (async () => {
          await assertJiraAdmin(accountId);
          phase.at = 'setup';
          await ensureMigrated();
          phase.at = 'edition';
          // Edition is resolved on the server for every call; resolvers enforce features.
          const edition = await decideForInvocation(license, environmentType);
          phase.at = 'handler';
          return fn(payload ?? {}, { accountId, environmentType, license, edition });
        })();
        const r = await withResolverBudget(`[ui] ${name}`, phase, work);
        if (r.ok) console.log(`[ui] ${name} ok`, { ms: Date.now() - started });
        return r;
      } catch (e) {
        const message = String((e as Error)?.message ?? e).slice(0, 300);
        const known = e instanceof ForbiddenError || e instanceof svc.BadRequest;
        if (!known) {
          console.error(`[ui] ${name} failed`, { phase: phase.at, ...errInfo(e) });
        }
        return {
          ok: false,
          error: known ? message : `Something went wrong: ${message}`,
          forbidden: e instanceof ForbiddenError,
        };
      }
    }),
  );
}

def('getStatus', async (_p, c) => ({
  ...(await svc.status(spikeAllowed(c.environmentType))),
  edition: svc.editionView(c.edition),
}));
def('getOverview', (p) => svc.overview(p));
def('answerReviewPrompt', (p) => svc.answerReviewPrompt(p));
def('getSample', () => svc.sampleGet());
def('startSample', () => svc.sampleStart());
def('decideSample', (p) => svc.sampleDecide(p));
def('finishSample', () => svc.sampleFinish());
def('deleteSample', () => svc.sampleDelete());
def('listSnapshots', () => svc.snapshots());
def('getSnapshot', (p) => svc.snapshotDetail(p));
def('startSnapshot', (p, c) =>
  svc.takeSnapshot(c.accountId, p.trigger === 'onboarding' ? 'onboarding' : 'manual'),
);
def('listProjects', () => listProjectsAsUser());
def('exploreProjects', (p) => svc.exploreProjects(p));
def('projectAccess', (p) => svc.projectDetail(p));
def('exploreGroups', (p) => svc.exploreGroups(p));
def('groupDetail', (p) => svc.groupInfo(p));
def('setGroupTracked', (p, c) => svc.setGroupTracked(p, c.accountId));
def('exploreSeats', (p) => svc.exploreSeats(p));
def('explorePeople', (p) => svc.explorePeople(p));
def('personAccess', (p) => svc.personInfo(p));
def('globalPermissions', (p) => svc.globalPermissions(p));
def('getChanges', (p) => svc.changes(p));
def('accessMatrix', (p) => svc.matrix(p));
def('listReviews', () => svc.reviews());
def('createReview', (p, c) => svc.createReview(p, c.accountId));
def('getReview', (p) => svc.reviewDetail(p));
def('presortReview', (p, c) => svc.reviewPresort(p, c.accountId, c.edition));
def('decideItems', (p, c) => svc.decideItems(p, c.accountId));
def('signReview', (p, c) => svc.signReview(p, c.accountId, c.edition));
def('verifyReview', (p, c) => svc.verifyReview(p, c.accountId, c.edition));
def('verifyChain', (_p, c) => svc.verifyChain(c.accountId, c.edition));
def('startSnapshotVerify', (p, c) => svc.startSnapshotVerify(p, c.accountId, c.edition));
def('getVerifyJob', (p, c) => svc.verifyJobStatus(p, c.edition));
def('deleteReview', (p, c) => svc.removeReview(p, c.accountId));
def('listExceptions', (p) => svc.exceptionsList(p));
def('listAlerts', (p, c) => svc.alertsList(p, c.edition));
def('dismissAlerts', (p, c) => svc.dismissAlerts(p, c.accountId, c.edition));
// Weekly digest: Standard and Advanced (no edition gate).
def('getWeeklyDigest', () => svc.weeklyDigest());
def('refreshWeeklyDigest', (_p, c) => svc.requestWeeklyDigest(c.accountId));
def('listCampaigns', (p, c) => svc.campaignsList(p, c.edition));
def('saveCampaign', (p, c) => svc.campaignSave(p, c.accountId, c.edition));
def('previewCampaign', (p, c) => svc.campaignPreview(p, c.edition));
def('startCampaignRun', (p, c) => svc.campaignStartRun(p, c.accountId, c.edition));
def('getCampaignRun', (p, c) => svc.campaignRunGet(p, c.edition));
def('pauseCampaign', (p, c) => svc.campaignPause(p, c.accountId, c.edition));
def('deleteCampaign', (p, c) => svc.campaignDelete(p, c.accountId, c.edition));
def('reassign', (p, c) => svc.campaignReassign(p, c.accountId, c.edition));
def('listRemediation', (p, c) => svc.remediationList(p, c.edition));
def('acceptRemediationRisk', (p, c) => svc.acceptRemediationRisk(p, c.accountId, c.edition));
def('getEvidencePack', (p, c) => svc.getEvidencePack(p, c.edition));
def('getSettings', (_p, c) => svc.settingsView(c.accountId, c.edition));
def('saveSettings', (p, c) => svc.updateSettings(p, c.accountId, c.edition));
def('getEdition', async (_p, c) => svc.editionView(c.edition));
def('setEditionOverride', async (p, c) =>
  svc.editionView(
    await setEditionOverride(c.accountId, p.edition ?? null, c.license, c.environmentType),
  ),
);
def('getActivity', () => svc.activity());
// Phase 3b, read-only. I (sharing) and K (security levels): both editions. J (audit log): Advanced.
def('getExposure', async () => {
  const [sharing, security] = await Promise.all([sharedItems(), securityLevels()]);
  return { sharing, security };
});
def('getAuditChanges', async (p, c) => {
  if (!c.edition.features.changeAlerts) return { denied: REQUIRES_ADVANCED } as const;
  return auditChanges(Math.min(30, Math.max(1, Number(p?.days) || 7)));
});
def('logExport', (p, c) => svc.logExport(p, c.accountId));
// Feature Parity Plus: expected-access policy rules and Jira work items (both Advanced).
def('getPolicies', async (_p, c) => (await import('./api/policies')).policiesOverview(c.edition));
def('savePolicy', async (p, c) =>
  (await import('./api/policies')).policySave(p, c.accountId, c.edition),
);
def('togglePolicy', async (p, c) =>
  (await import('./api/policies')).policyToggle(p, c.accountId, c.edition),
);
def('deletePolicy', async (p, c) =>
  (await import('./api/policies')).policyDelete(p, c.accountId, c.edition),
);
def('evaluatePolicies', async (_p, c) =>
  (await import('./api/policies')).policiesEvaluate(c.accountId, c.edition),
);
def('setViolationStatus', async (p, c) =>
  (await import('./api/policies')).violationSetStatus(p, c.accountId, c.edition),
);
def('createViolationIssue', async (p, c) =>
  (await import('./api/policies')).violationCreateIssue(p, c.accountId, c.edition),
);
def('savePolicyWorkItems', async (p, c) =>
  (await import('./api/policies')).savePolicyWorkItems(p, c.accountId, c.edition),
);
def('getPolicyEvidence', async (p, c) =>
  (await import('./api/policies')).policyEvidence(p, c.accountId, c.edition),
);

/** Dev-only spike: probes as interactive user + as app, and enqueues an offline-impersonation probe
 *  for the caller (accountId taken from the server-side context, never from the payload). */
def('runSpike', async (_p, c) => {
  // Dev-only: needs the ACCESSRADAR_SPIKE=1 variable AND the development environment.
  if (!spikeAllowed(c.environmentType)) throw new svc.BadRequest('Spike disabled');
  return runSpikeResolver(c.accountId);
});

/** Dev-only E2E hook: clears the stored answer of the review request so it can be shown again. */
def('devResetReviewPrompt', async (_p, c) => {
  if (!spikeAllowed(c.environmentType)) throw new svc.BadRequest('Spike disabled');
  return svc.resetReviewPrompt();
});

/** Dev-only E2E hook for Recheck (C5): see simulateAccessChange. Only touches reviews named "E2E C5...". */
def('devSimulateAccessChange', async (_p, c) => {
  if (!spikeAllowed(c.environmentType)) throw new svc.BadRequest('Spike disabled');
  return svc.devSimulateAccessChange();
});

export const resolverHandler = resolver.getDefinitions();

// ---------- project settings page resolver (not Jira-admin-gated) ----------
const projectResolver = new Resolver();

type ProjectCtx = Ctx & {
  projectId: string;
  access: 'assignee' | 'site-admin' | 'not-assigned';
  /** No open review exists for this space, so the caller may start their own. */
  canStart: boolean;
};
type ProjectHandler = (payload: any, ctx: ProjectCtx) => Promise<unknown>;

/**
 * Project settings page: license → projectId from extension context → ADMINISTER_PROJECTS
 * (or site admin). Self review of the caller's own space is on every edition (C8); campaign
 * assignments only exist on Advanced. Payload project ids are ignored.
 */
function defProject(name: string, fn: ProjectHandler) {
  projectResolver.define(name, ({ payload, context }) =>
    withLogContext(context, async () => {
      const started = Date.now();
      try {
        const license = (context as { license?: EditionLicense | null }).license ?? null;
        if (!isLicensed({ license })) {
          await rememberInactiveLicense(license);
          return { ok: false, error: UNLICENSED_MESSAGE };
        }
        const accountId = (context as { accountId?: string }).accountId ?? '';
        const extension = (context as { extension?: { project?: { id?: string } } }).extension;
        const projectId = extension?.project?.id ? String(extension.project.id) : '';
        if (!projectId) return { ok: false, error: 'Space context missing', forbidden: true };

        const environmentType = (context as { environmentType?: string }).environmentType;
        const phase: Phase = { at: 'setup' };
        const work = (async () => {
          await ensureMigrated();
          phase.at = 'edition';
          const edition = await decideForInvocation(license, environmentType);
          phase.at = 'auth';
          const siteAdmin = await isJiraAdmin(accountId);
          if (!siteAdmin) await assertProjectAdminister(accountId, projectId);

          phase.at = 'handler';
          const open = await findOpenAssignmentForProject(projectId);
          const access = assignmentAccess({
            accountId,
            assignee: open?.assignee ?? null,
            isSiteAdmin: siteAdmin,
          });

          const data = await fn(payload ?? {}, {
            accountId,
            environmentType,
            license,
            edition,
            projectId,
            access,
            canStart: !open,
          });
          return { data } as const;
        })();
        const r = await withResolverBudget(`[project] ${name}`, phase, work);
        if (!r.ok) return r;
        if ('denied' in r.data) return { ok: false, error: r.data.denied };
        console.log(`[project] ${name} ok`, { ms: Date.now() - started });
        return { ok: true, data: r.data.data };
      } catch (e) {
        const message = String((e as Error)?.message ?? e).slice(0, 300);
        const known = e instanceof ForbiddenError || e instanceof svc.BadRequest;
        if (!known) console.error(`[project] ${name} failed`, errInfo(e));
        return {
          ok: false,
          error: known ? message : `Something went wrong: ${message}`,
          forbidden: e instanceof ForbiddenError,
        };
      }
    }),
  );
}

defProject('getMyAssignment', (_p, c) =>
  svc.projectMyAssignment(c.projectId, c.accountId, c.access, c.canStart),
);
defProject('startSelfReview', (_p, c) => svc.projectStartSelfReview(c.projectId, c.accountId));
defProject('decideAssignedItems', (p, c) =>
  svc.projectDecideItems(c.projectId, c.accountId, c.access, p),
);
defProject('submitAssignment', (p, c) =>
  svc.projectSubmitAssignment(c.projectId, c.accountId, c.access, p),
);
defProject('dismissNotice', (p, c) => svc.projectDismissNotice(c.projectId, c.accountId, p));

export const projectResolverHandler = projectResolver.getDefinitions();

// ---------- lifecycle trigger ----------
interface LifecycleEvent {
  eventType?: string;
  installerAccountId?: string;
  upgraderAccountId?: string;
}
export async function lifecycleHandler(event: LifecycleEvent, context?: unknown) {
  return withLogContext(context, async () => {
    await push({ step: 'MIGRATE' });
    const who = event.installerAccountId ?? event.upgraderAccountId;
    await spikeOnInstall(who);
    console.log('[lifecycle] enqueued migrations', {
      spike: spikeEnabled(),
      hasAccount: Boolean(who),
    });
  });
}

// ---------- scheduled triggers ----------
export async function tickHandler(_event?: unknown, context?: unknown) {
  return withLogContext(context, async () => {
    const now = Date.now();
    resetSqlRequestCount();
    try {
      const memo = readGateMemo(now);
      if (memo && shouldFastPath(memo, now)) {
        console.log('[tick] fast', { sql: sqlRequestCount() });
        return { statusCode: 204 };
      }

      let gate;
      try {
        gate = await loadGate();
      } catch (e) {
        if (isMissingKvTable(e)) {
          clearGateMemo();
          await push({ step: 'MIGRATE' });
          console.log('[tick] migrate enqueued');
          return { statusCode: 204 };
        }
        throw e;
      }

      if (gate && shouldFastPath(gate, now)) {
        writeGateMemo(gate, now);
        console.log('[tick] fast', { sql: sqlRequestCount() });
        return { statusCode: 204 };
      }

      // Slow path: migrations, resume deferred queue events, optional stale fail, schedule, rewrite gate.
      await ensureMigrated();
      const deferred = await resumeDeferredEvents().catch(() => ({ resumed: 0, remaining: 0 }));
      if (!gate || gate.staleCheckAfter !== null) {
        const stale = await failStale();
        if (stale) console.warn('[tick] marked stale snapshots failed', { stale });
      }
      await scheduledTick();
      await refreshGate(now);
      if (deferred.remaining > 0) await bumpGate().catch(() => undefined);
      await spikeOnTick();
      console.log('[tick] slow', { sql: sqlRequestCount(), ms: sqlRequestMillis() });
    } catch (e) {
      clearGateMemo();
      console.error('[tick] failed', errInfo(e));
    }
    return { statusCode: 204 };
  });
}

/** Daily tick: personal-data report (each account at most once per 7 days) + pseudonymisation of closed accounts. */
/** Weekly scheduled trigger: queue the in-app weekly digest (Standard and Advanced). */
export async function digestHandler(_event?: unknown, context?: unknown) {
  return withLogContext(context, async () => {
    await push({ step: 'DIGEST' });
    console.log('[digest] queued');
    return { statusCode: 204 };
  });
}

export async function privacyHandler(_event?: unknown, context?: unknown) {
  return withLogContext(context, async () => {
    await push({ step: 'PRIVACY' });
    console.log('[privacy] report queued');
    // Daily expected-access policy check (Advanced) against the latest snapshot, no new trigger.
    await push({ step: 'POLICIES', policyTrigger: 'scheduled' }).catch(() => undefined);
    return { statusCode: 204 };
  });
}

// ---------- queue consumer ----------
/**
 * Queue consumer entry point. Every step is wrapped so a failure is logged with its context
 * (step, snapshot, job, attempt) instead of surfacing as a bare "Unhandled exception" with no
 * app log. Delivery semantics are unchanged: steps that did not ask for a retry before still do
 * not get one (MIGRATE and the snapshot steps keep their own InvocationError retries).
 */
export async function collectorHandler(event: AsyncEvent<CollectEvent>, context?: unknown) {
  return withLogContext(context ?? (event as { context?: unknown })?.context, async () => {
    resetSqlRequestCount();
    try {
      return await runCollectorEvent(event);
    } catch (e) {
      const body = (event?.body ?? {}) as Partial<CollectEvent>;
      const attempt =
        (event as { retryContext?: { retryCount?: number } })?.retryContext?.retryCount ?? 0;
      if (isInvocationLimitReachedError(e)) {
        console.warn('[collector] cyclic invocation limit reached; skipping retry', {
          step: body.step ?? 'unknown',
          ...(Number.isInteger(body.snapshotSeq) ? { snapshotSeq: body.snapshotSeq } : {}),
          ...(Number.isInteger(body.seq) ? { seq: body.seq } : {}),
          ...(typeof body.runId === 'string' ? { runId: body.runId } : {}),
          ...(body.batch !== undefined ? { batch: body.batch } : {}),
          attempt,
        });
        return;
      }
      console.error('[collector] step failed', {
        step: body.step ?? 'unknown',
        ...(Number.isInteger(body.snapshotSeq) ? { snapshotSeq: body.snapshotSeq } : {}),
        ...(Number.isInteger(body.seq) ? { seq: body.seq } : {}),
        ...(typeof body.jobId === 'string' ? { jobId: body.jobId } : {}),
        ...(typeof body.runId === 'string' ? { runId: body.runId } : {}),
        ...(body.batch !== undefined ? { batch: body.batch } : {}),
        attempt,
        ...errInfo(e),
      });
      // Snapshot steps are idempotent (job_step); a transient SQL error before the step's own
      // handling (snapshot lookup, step state) gets a bounded retry instead of a stuck snapshot.
      if (body.step && SNAPSHOT_STEPS.has(body.step) && attempt < 2)
        return new InvocationError({
          retryAfter: 60,
          retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST,
        });
      return;
    }
  });
}

const SNAPSHOT_STEPS = new Set<string>(['PLAN', 'PROJECTS', 'DIRECTORY', 'GROUPS', 'FINALIZE']);

async function runCollectorEvent(event: AsyncEvent<CollectEvent>) {
  const body = event.body;
  switch (body.step) {
    case 'MIGRATE': {
      try {
        const applied = await runMigrations();
        console.log('[migrate] applied', applied.length);
      } catch (e) {
        console.error('[migrate] failed', errInfo(e));
        return new InvocationError({
          retryAfter: 60,
          retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST,
        });
      }
      return;
    }
    case 'PRIVACY': {
      await ensureMigrated();
      const r = await runPrivacyReport();
      console.log('[privacy] reported', r);
      await svc.runExpireExceptions();
      // Audit log retention also runs daily, so it applies even when no snapshots are taken.
      const settings = effectiveSchedule(await getSettings(), (await backgroundEdition()).features);
      const cutoff = Date.now() - settings.retentionDays * 86400_000;
      const auditEvents = await purgeAudit(cutoff);
      const notices = await purgeNotices(cutoff);
      if (auditEvents || notices) console.log('[retention] deleted', { auditEvents, notices });
      return;
    }
    case 'VERIFY_SNAPSHOT': {
      await ensureMigrated();
      if (typeof body.jobId === 'string') await svc.runVerifySnapshotJob(body.jobId);
      return;
    }
    case 'REMEDIATION': {
      await ensureMigrated();
      if (Number.isInteger(body.seq)) await svc.runRemediationCheck(Number(body.seq));
      return;
    }
    case 'DIGEST': {
      await ensureMigrated();
      await svc.runWeeklyDigest();
      return;
    }
    case 'ALERTS': {
      await ensureMigrated();
      if (Number.isInteger(body.seq)) await svc.runAlertsCheck(Number(body.seq));
      return;
    }
    case 'POLICIES': {
      await ensureMigrated();
      // Advanced only; the service returns early on Standard.
      await (
        await import('./api/policies')
      ).runPolicyEvaluation(
        body.policyTrigger === 'snapshot' ? 'snapshot' : 'scheduled',
        await backgroundEdition(),
      );
      return;
    }
    case 'CAMPAIGN_RUN': {
      await ensureMigrated();
      if (typeof body.runId === 'string')
        await (
          await import('./collector/campaignRun')
        ).runCampaignRun(body.runId, Number(body.waits) || 0);
      return;
    }
    case 'CAMPAIGN_MATERIALIZE': {
      await ensureMigrated();
      if (typeof body.runId === 'string')
        await (
          await import('./collector/campaignRun')
        ).runCampaignMaterialize(body.runId, Number(body.cursor) || 0);
      return;
    }
    case 'REMINDERS': {
      await ensureMigrated();
      const n = await (await import('./collector/campaignRun')).runReminders();
      if (n) console.log('[reminders] issued', { count: n });
      return;
    }
    case 'SELFTEST':
      await ensureMigrated();
      await spikeSelfTest();
      return;
    case 'SPIKE':
      await spikeProbe(body.impersonateAccountId);
      return;
    default:
      await ensureMigrated();
      return runCollectStep(event);
  }
}
