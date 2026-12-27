/**
 * Expected-access policy rules and optional Jira work items (Feature Parity Plus).
 * Both are Advanced features: every entry point checks the server-side edition decision.
 */
import api, { route } from '@forge/api';
import { canonicalJson, sha256 } from '../engine/facts';
import {
  diffViolations,
  evaluatePolicies,
  POLICY_RULE_TYPES,
  POLICY_SEVERITIES,
  type PolicyRule,
  type PolicyRuleType,
  type PolicySeverity,
} from '../engine/policies';
import { audit } from '../db/audit';
import {
  allViolations,
  deletePolicy as dbDeletePolicy,
  getPolicy,
  getPolicyRun,
  getViolation,
  getWorkItems,
  insertPolicy,
  insertViolations,
  linkViolationIssue,
  listPolicies,
  listViolations,
  refreshViolation,
  resolveViolations,
  resolveViolationsOutside,
  sanitizeWorkItems,
  saveWorkItems,
  setPolicyEnabled,
  setViolationStatus,
  setPolicyRun,
  updatePolicy,
  type PolicyInput,
  type StoredPolicy,
  type ViolationRow,
  type WorkItemSettings,
} from '../db/policies';
import { latestCommitted } from '../db/snapshots';
import { REQUIRES_ADVANCED } from '../domain/edition';
import type { EditionDecision } from './edition';
import { BadRequest, stateFor } from './service';

export function assertPolicyRules(edition: Pick<EditionDecision, 'features'>) {
  if (!edition.features.policyRules) throw new BadRequest(REQUIRES_ADVANCED);
}
export function assertJiraWorkItems(edition: Pick<EditionDecision, 'features'>) {
  if (!edition.features.policyRules || !edition.features.jiraWorkItems)
    throw new BadRequest(REQUIRES_ADVANCED);
}

const PERMISSION_KEY = /^[A-Z][A-Z0-9_]{1,63}$/;
const SPACE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function text(v: unknown, max: number, label: string, required = false): string | null {
  if (v === undefined || v === null || v === '') {
    if (required) throw new BadRequest(`${label} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new BadRequest(`${label} must be text`);
  const s = v.trim();
  if (!s && required) throw new BadRequest(`${label} is required`);
  if (s.length > max) throw new BadRequest(`${label} is too long (max ${max})`);
  return s || null;
}

/** Runtime validation of a policy from the UI. */
export function sanitizePolicyInput(p: any, base?: StoredPolicy): PolicyInput {
  const src = { ...(base ?? {}), ...(p && typeof p === 'object' ? p : {}) } as Record<
    string,
    unknown
  >;
  const ruleType = String(src.ruleType ?? '') as PolicyRuleType;
  if (!POLICY_RULE_TYPES.includes(ruleType)) throw new BadRequest('Unknown policy rule type');
  const severity = (String(src.severity ?? 'medium') || 'medium') as PolicySeverity;
  if (!POLICY_SEVERITIES.includes(severity)) throw new BadRequest('Unknown severity');
  const name = text(src.name, 200, 'Name', true)!;
  const description = text(src.description, 1000, 'Description');
  let spaceKey = text(src.spaceKey, 64, 'Space key');
  if (spaceKey && !SPACE_KEY.test(spaceKey)) throw new BadRequest('Space key is not valid');
  spaceKey = spaceKey ? spaceKey.toUpperCase() : null;
  let permissionKey = text(src.permissionKey, 128, 'Permission');
  if (permissionKey) permissionKey = permissionKey.toUpperCase();
  if (permissionKey && !PERMISSION_KEY.test(permissionKey))
    throw new BadRequest('Permission key is not valid');
  const targetAccountId = text(src.targetAccountId, 128, 'Account');
  if (targetAccountId && !/^[\w:-]{1,128}$/.test(targetAccountId))
    throw new BadRequest('Account is not valid');
  const targetGroupName = text(src.targetGroupName, 255, 'Group');
  const allowedGroups = Array.isArray(src.allowedGroups)
    ? [
        ...new Set(
          src.allowedGroups
            .filter((g): g is string => typeof g === 'string')
            .map((g) => g.trim())
            .filter((g) => g && g.length <= 255),
        ),
      ].slice(0, 50)
    : [];
  let maxCount: number | null = null;
  if (ruleType === 'max_site_admins') {
    const n = Number(src.maxCount);
    if (!Number.isInteger(n) || n < 0 || n > 10000)
      throw new BadRequest('Maximum site admins must be a whole number from 0 to 10000');
    maxCount = n;
    spaceKey = null;
    permissionKey = null;
  }
  if (ruleType === 'allowed_groups_only_space' || ruleType === 'forbidden_actor_space') {
    if (!spaceKey) throw new BadRequest('Space key is required');
  }
  if (ruleType === 'allowed_groups_only_space' && !allowedGroups.length)
    throw new BadRequest('Add at least one allowed group');
  if (ruleType === 'forbidden_permission' && !permissionKey)
    throw new BadRequest('Permission is required');
  if (ruleType !== 'forbidden_actor_space' && (targetAccountId || targetGroupName)) {
    // Targets only apply to the forbidden-actor rule.
  }
  return {
    name,
    description,
    ruleType,
    severity,
    spaceKey,
    permissionKey,
    targetAccountId: ruleType === 'forbidden_actor_space' ? targetAccountId : null,
    targetGroupName:
      ruleType === 'forbidden_actor_space' && !targetAccountId ? targetGroupName : null,
    allowedGroups: ruleType === 'max_site_admins' ? [] : allowedGroups,
    maxCount,
    enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
    autoCreateIssue: typeof src.autoCreateIssue === 'boolean' ? src.autoCreateIssue : false,
  };
}

const policyView = (p: StoredPolicy, openCount: number) => ({ ...p, openViolations: openCount });

export async function policiesOverview(edition: EditionDecision) {
  const features = {
    policyRules: edition.features.policyRules,
    jiraWorkItems: edition.features.jiraWorkItems,
  };
  if (!edition.features.policyRules)
    return { locked: true, features, policies: [], violations: [], run: null, workItems: null };
  const [policies, violations, run, workItems, snap] = await Promise.all([
    listPolicies(),
    listViolations({ status: 'all', limit: 1000 }),
    getPolicyRun(),
    getWorkItems(),
    latestCommitted(),
  ]);
  const open = new Map<string, number>();
  for (const v of violations)
    if (v.status !== 'resolved') open.set(v.policyId, (open.get(v.policyId) ?? 0) + 1);
  return {
    locked: false,
    features,
    policies: policies.map((p) => policyView(p, open.get(p.id) ?? 0)),
    violations,
    run,
    workItems,
    latestSnapshot: snap?.seq ?? null,
  };
}

export async function policySave(p: any, accountId: string, edition: EditionDecision) {
  assertPolicyRules(edition);
  const id = typeof p.id === 'string' && p.id ? p.id : null;
  if (id) {
    const base = await getPolicy(id);
    if (!base) throw new BadRequest('Policy not found');
    const input = sanitizePolicyInput(p, base);
    await updatePolicy(id, input);
    await audit(accountId, 'policy.updated', id, { name: input.name, ruleType: input.ruleType });
    return { id };
  }
  const input = sanitizePolicyInput(p);
  const newId = await insertPolicy(input, accountId);
  await audit(accountId, 'policy.created', newId, { name: input.name, ruleType: input.ruleType });
  return { id: newId };
}

export async function policyToggle(p: any, accountId: string, edition: EditionDecision) {
  assertPolicyRules(edition);
  const id = text(p.id, 36, 'Policy', true)!;
  if (typeof p.enabled !== 'boolean') throw new BadRequest('enabled must be true or false');
  if (!(await getPolicy(id))) throw new BadRequest('Policy not found');
  await setPolicyEnabled(id, p.enabled);
  await audit(accountId, p.enabled ? 'policy.enabled' : 'policy.disabled', id, {});
  return { ok: true };
}

export async function policyDelete(p: any, accountId: string, edition: EditionDecision) {
  assertPolicyRules(edition);
  const id = text(p.id, 36, 'Policy', true)!;
  if (!(await getPolicy(id))) throw new BadRequest('Policy not found');
  await dbDeletePolicy(id);
  await audit(accountId, 'policy.deleted', id, {});
  return { ok: true };
}

export async function violationSetStatus(p: any, accountId: string, edition: EditionDecision) {
  assertPolicyRules(edition);
  const id = Number(p.id);
  if (!Number.isInteger(id) || id <= 0) throw new BadRequest('Violation id is required');
  const status = p.status === 'acknowledged' ? 'acknowledged' : p.status === 'open' ? 'open' : null;
  if (!status) throw new BadRequest('Unknown status');
  const v = await getViolation(id);
  if (!v) throw new BadRequest('Violation not found');
  if (v.status === 'resolved') throw new BadRequest('Resolved violations cannot be changed');
  await setViolationStatus(id, status);
  await audit(accountId, `violation.${status}`, String(id), { policyId: v.policyId });
  return { ok: true };
}

export type EvaluationResult = {
  snapshotSeq: number | null;
  policies: number;
  opened: number;
  resolved: number;
  open: number;
  issuesCreated: number;
  skipped?: string;
};

/** Evaluate enabled policies against the latest committed snapshot and diff the violations. */
export async function runPolicyEvaluation(
  trigger: 'scheduled' | 'snapshot' | 'manual',
  edition: Pick<EditionDecision, 'features'>,
  actor = 'system',
): Promise<EvaluationResult> {
  const empty = {
    snapshotSeq: null,
    policies: 0,
    opened: 0,
    resolved: 0,
    open: 0,
    issuesCreated: 0,
  };
  if (!edition.features.policyRules) return { ...empty, skipped: 'standard' };
  const snap = await latestCommitted();
  if (!snap) return { ...empty, skipped: 'no-snapshot' };
  const policies = await listPolicies();
  const state = await stateFor(snap.seq);
  const { findings, evaluated } = evaluatePolicies(state, policies as PolicyRule[]);
  const existing = await allViolations();
  const diff = diffViolations(existing, findings, evaluated);
  const now = Date.now();
  await insertViolations(diff.insert, snap.seq, now);
  for (const u of diff.update) await refreshViolation(u.id, u.finding, snap.seq, now, u.reopen);
  await resolveViolations(diff.resolve, now);
  await resolveViolationsOutside(evaluated, now);
  const after = await listViolations({ status: 'active', limit: 1000 });
  let issuesCreated = 0;
  const workItems = await getWorkItems();
  if (
    edition.features.jiraWorkItems &&
    workItems.enabled &&
    workItems.autoCreate &&
    workItems.projectKey
  ) {
    const byId = new Map(policies.map((p) => [p.id, p]));
    const newKeys = new Set(diff.insert.map((f) => f.dedupeKey));
    const reopened = new Set(diff.update.filter((u) => u.reopen).map((u) => u.finding.dedupeKey));
    for (const v of after) {
      if (v.issueKey || v.status !== 'open') continue;
      if (!newKeys.has(v.dedupeKey) && !reopened.has(v.dedupeKey)) continue;
      if (!byId.get(v.policyId)?.autoCreateIssue) continue;
      const r = await createIssueForViolation(v, byId.get(v.policyId)!, workItems, 'system');
      if (r.ok) issuesCreated += 1;
      else if (r.status === 401 || r.status === 403) break;
    }
  }
  const result: EvaluationResult = {
    snapshotSeq: snap.seq,
    policies: evaluated.length,
    opened: diff.insert.length + diff.update.filter((u) => u.reopen).length,
    resolved: diff.resolve.length,
    open: after.length,
    issuesCreated,
  };
  await setPolicyRun({ at: now, trigger, ...result, snapshotSeq: snap.seq });
  await audit(actor, 'policy.evaluated', `#${snap.seq}`, { trigger, ...result });
  console.log('[policies] evaluated', { trigger, ...result });
  return result;
}

export async function policiesEvaluate(accountId: string, edition: EditionDecision) {
  assertPolicyRules(edition);
  const r = await runPolicyEvaluation('manual', edition, accountId);
  if (r.skipped === 'no-snapshot') throw new BadRequest('Take a snapshot first');
  return r;
}

// ---------- Jira work items (opt-in) ----------

export async function savePolicyWorkItems(p: any, accountId: string, edition: EditionDecision) {
  assertJiraWorkItems(edition);
  const candidate = sanitizeWorkItems(p, await getWorkItems());
  if (candidate.enabled && !candidate.projectKey) throw new BadRequest('Space key is required');
  const next = await saveWorkItems(p);
  await audit(accountId, 'policy.work_items_saved', null, {
    enabled: next.enabled,
    projectKey: next.projectKey,
    autoCreate: next.autoCreate,
  });
  return next;
}

const adfText = (text: string) => ({ type: 'text', text });
const adfPara = (label: string, value: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text: `${label}: `, marks: [{ type: 'strong' }] }, adfText(value)],
});

export function violationIssueBody(
  v: ViolationRow,
  policy: Pick<StoredPolicy, 'name' | 'severity' | 'ruleType'>,
  settings: WorkItemSettings,
  now: number,
) {
  const why = v.why.paths.map((p) => `${p.permission}: ${p.path}`);
  if (v.why.adminCount !== undefined)
    why.push(`${v.why.adminCount} active site admins, cap ${v.why.maxCount}`);
  return {
    fields: {
      project: { key: settings.projectKey },
      issuetype: { name: settings.issueType || 'Task' },
      summary: `[AccessRadar] ${policy.name}: ${v.actorLabel}`.slice(0, 250),
      labels: settings.labels,
      description: {
        type: 'doc',
        version: 1,
        content: [
          adfPara('Policy', policy.name),
          adfPara('Severity', policy.severity),
          adfPara('Actor', `${v.actorLabel} (${v.actorKey})`),
          adfPara('Space', v.spaceKey ?? 'Site'),
          adfPara('Permission', v.permissionKey ?? 'Any permission'),
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Why', marks: [{ type: 'strong' }] }],
          },
          {
            type: 'bulletList',
            content: (why.length ? why : ['No grant path recorded']).map((w) => ({
              type: 'listItem',
              content: [{ type: 'paragraph', content: [adfText(w)] }],
            })),
          },
          adfPara('Snapshot', `#${v.snapshotId}`),
          adfPara('Detected', new Date(now).toISOString()),
        ],
      },
    },
  };
}

export type IssueResult =
  { ok: true; issueKey: string } | { ok: false; status: number; error: string };

export async function createIssueForViolation(
  v: ViolationRow,
  policy: StoredPolicy,
  settings: WorkItemSettings,
  actor: string,
): Promise<IssueResult> {
  if (v.issueKey) return { ok: true, issueKey: v.issueKey };
  const now = Date.now();
  let res: { ok: boolean; status: number; json: () => Promise<any>; text: () => Promise<string> };
  try {
    res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(violationIssueBody(v, policy, settings, now)),
    });
  } catch {
    return { ok: false, status: 0, error: 'Jira could not be reached. Try again later.' };
  }
  if (!res.ok) {
    const error =
      res.status === 401 || res.status === 403
        ? 'AccessRadar is not allowed to create work items in this space. Check the space key and the app permissions.'
        : res.status === 400 || res.status === 404
          ? 'Jira rejected the work item. Check the space key and the work type name.'
          : `Jira returned an error (${res.status}). Try again later.`;
    console.warn('[policies] work item failed', { status: res.status });
    return { ok: false, status: res.status, error };
  }
  const body = (await res.json().catch(() => ({}))) as { key?: string };
  if (!body.key)
    return { ok: false, status: res.status, error: 'Jira did not return a work item key.' };
  await linkViolationIssue(v.id, body.key, now);
  await audit(actor, 'violation.issue_created', String(v.id), {
    issueKey: body.key,
    policyId: v.policyId,
  });
  return { ok: true, issueKey: body.key };
}

export async function violationCreateIssue(p: any, accountId: string, edition: EditionDecision) {
  assertJiraWorkItems(edition);
  const id = Number(p.id);
  if (!Number.isInteger(id) || id <= 0) throw new BadRequest('Violation id is required');
  const settings = await getWorkItems();
  if (!settings.enabled || !settings.projectKey)
    throw new BadRequest('Turn on Jira work items and set a space key first');
  const v = await getViolation(id);
  if (!v) throw new BadRequest('Violation not found');
  if (v.issueKey) return { issueKey: v.issueKey, existing: true };
  const policy = await getPolicy(v.policyId);
  if (!policy) throw new BadRequest('Policy not found');
  const r = await createIssueForViolation(v, policy, settings, accountId);
  if (!r.ok) throw new BadRequest(r.error);
  return { issueKey: r.issueKey, existing: false };
}

// ---------- signed evidence (Advanced) ----------

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function policyEvidence(p: any, accountId: string, edition: EditionDecision) {
  assertPolicyRules(edition);
  const format = p.format === 'csv' ? 'csv' : 'json';
  const [policies, violations, run] = await Promise.all([
    listPolicies(),
    listViolations({ status: 'all', limit: 1000 }),
    getPolicyRun(),
  ]);
  const names = new Map(policies.map((x) => [x.id, x.name]));
  const document = {
    product: 'AccessRadar',
    kind: 'policy-evidence',
    version: 1,
    generatedAt: Date.now(),
    lastRun: run,
    policies: policies.map((x) => {
      const { createdBy, ...rest } = x;
      void createdBy;
      return rest;
    }),
    violations: violations.map((v) => ({ ...v, policyName: names.get(v.policyId) ?? null })),
  };
  const hash = sha256(canonicalJson(document));
  await audit(accountId, 'policy.evidence_exported', null, { format, hash });
  if (format === 'json')
    return {
      format,
      filename: 'accessradar-policy-evidence.json',
      content: JSON.stringify({ ...document, sha256: hash }, null, 2),
      sha256: hash,
    };
  const header = [
    'policy',
    'status',
    'actor',
    'actor_key',
    'space',
    'permission',
    'why',
    'jira_work_item',
    'snapshot',
    'first_seen',
    'last_seen',
    'resolved_at',
  ];
  const lines = [header.join(',')];
  for (const v of document.violations) {
    lines.push(
      [
        v.policyName,
        v.status,
        v.actorLabel,
        v.actorKey,
        v.spaceKey,
        v.permissionKey,
        v.why.paths.map((x) => `${x.permission}: ${x.path}`).join(' | '),
        v.issueKey,
        v.snapshotId,
        new Date(v.firstSeenAt).toISOString(),
        new Date(v.lastSeenAt).toISOString(),
        v.resolvedAt ? new Date(v.resolvedAt).toISOString() : '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  lines.push(`# sha256,${hash}`);
  return {
    format,
    filename: 'accessradar-policy-evidence.csv',
    content: lines.join('\n'),
    sha256: hash,
  };
}
