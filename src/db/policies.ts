import { randomUUID } from 'node:crypto';
import { chunk, exec, limitClause, placeholders, q } from './sql';
import { kvGet, kvSet } from './settings';
import type {
  PolicyFinding,
  PolicyRule,
  PolicyRuleType,
  PolicySeverity,
  ViolationStatus,
  WhyDetail,
} from '../engine/policies';

const parseJson = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

function toPolicy(
  r: any,
): PolicyRule & { createdBy: string; createdAt: number; updatedAt: number } {
  return {
    id: String(r.id),
    name: String(r.name),
    description: r.description ?? null,
    ruleType: r.rule_type as PolicyRuleType,
    severity: r.severity as PolicySeverity,
    spaceKey: r.space_key ?? null,
    permissionKey: r.permission_key ?? null,
    targetAccountId: r.target_account_id ?? null,
    targetGroupName: r.target_group_name ?? null,
    allowedGroups: parseJson<string[]>(r.allowed_groups_json, []),
    maxCount: r.max_count === null || r.max_count === undefined ? null : Number(r.max_count),
    enabled: Number(r.enabled) === 1,
    autoCreateIssue: Number(r.auto_create_issue) === 1,
    createdBy: String(r.created_by),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

export type StoredPolicy = ReturnType<typeof toPolicy>;

export async function listPolicies(): Promise<StoredPolicy[]> {
  const rows = await q<any>(
    'SELECT * FROM access_policy ORDER BY updated_at DESC, id DESC LIMIT 500',
  );
  return rows.map(toPolicy);
}

export async function getPolicy(id: string): Promise<StoredPolicy | null> {
  const rows = await q<any>('SELECT * FROM access_policy WHERE id = ?', id);
  return rows[0] ? toPolicy(rows[0]) : null;
}

export type PolicyInput = Omit<PolicyRule, 'id'>;

export async function insertPolicy(input: PolicyInput, createdBy: string): Promise<string> {
  const id = randomUUID();
  const now = Date.now();
  await exec(
    `INSERT INTO access_policy (id, name, description, rule_type, severity, space_key, permission_key,
      target_account_id, target_group_name, allowed_groups_json, max_count, enabled, auto_create_issue,
      created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.name,
    input.description,
    input.ruleType,
    input.severity,
    input.spaceKey,
    input.permissionKey,
    input.targetAccountId,
    input.targetGroupName,
    JSON.stringify(input.allowedGroups),
    input.maxCount,
    input.enabled ? 1 : 0,
    input.autoCreateIssue ? 1 : 0,
    createdBy.slice(0, 128),
    now,
    now,
  );
  return id;
}

export async function updatePolicy(id: string, input: PolicyInput): Promise<void> {
  await exec(
    `UPDATE access_policy SET name = ?, description = ?, rule_type = ?, severity = ?, space_key = ?,
      permission_key = ?, target_account_id = ?, target_group_name = ?, allowed_groups_json = ?,
      max_count = ?, enabled = ?, auto_create_issue = ?, updated_at = ? WHERE id = ?`,
    input.name,
    input.description,
    input.ruleType,
    input.severity,
    input.spaceKey,
    input.permissionKey,
    input.targetAccountId,
    input.targetGroupName,
    JSON.stringify(input.allowedGroups),
    input.maxCount,
    input.enabled ? 1 : 0,
    input.autoCreateIssue ? 1 : 0,
    Date.now(),
    id,
  );
}

export async function setPolicyEnabled(id: string, enabled: boolean): Promise<void> {
  await exec(
    'UPDATE access_policy SET enabled = ?, updated_at = ? WHERE id = ?',
    enabled ? 1 : 0,
    Date.now(),
    id,
  );
}

export async function deletePolicy(id: string): Promise<void> {
  await exec('DELETE FROM policy_violation WHERE policy_id = ?', id);
  await exec('DELETE FROM access_policy WHERE id = ?', id);
}

export interface ViolationRow {
  id: number;
  policyId: string;
  dedupeKey: string;
  snapshotId: number;
  status: ViolationStatus;
  actorType: string;
  actorKey: string;
  actorLabel: string;
  spaceKey: string | null;
  permissionKey: string | null;
  why: WhyDetail;
  issueKey: string | null;
  issueCreatedAt: number | null;
  firstSeenAt: number;
  lastSeenAt: number;
  resolvedAt: number | null;
}

function toViolation(r: any): ViolationRow {
  return {
    id: Number(r.id),
    policyId: String(r.policy_id),
    dedupeKey: String(r.dedupe_key),
    snapshotId: Number(r.snapshot_id),
    status: r.status as ViolationStatus,
    actorType: String(r.actor_type),
    actorKey: String(r.actor_key),
    actorLabel: String(r.actor_label),
    spaceKey: r.space_key ?? null,
    permissionKey: r.permission_key ?? null,
    why: parseJson<WhyDetail>(r.why_json, { rule: 'forbidden_permission', paths: [] }),
    issueKey: r.issue_key ?? null,
    issueCreatedAt:
      r.issue_created_at === null || r.issue_created_at === undefined
        ? null
        : Number(r.issue_created_at),
    firstSeenAt: Number(r.first_seen_at),
    lastSeenAt: Number(r.last_seen_at),
    resolvedAt:
      r.resolved_at === null || r.resolved_at === undefined ? null : Number(r.resolved_at),
  };
}

/** Every stored violation (bounded), for diffing across runs. */
export async function allViolations(): Promise<ViolationRow[]> {
  const rows = await q<any>(
    'SELECT * FROM policy_violation ORDER BY last_seen_at DESC, id DESC LIMIT 5000',
  );
  return rows.map(toViolation);
}

/** User-facing list, newest first by time (R-15.1: never by auto-increment id alone). */
export async function listViolations(filter: {
  status?: ViolationStatus | 'active' | 'all';
  policyId?: string | null;
  limit?: number;
}): Promise<ViolationRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  const status = filter.status ?? 'active';
  if (status === 'active') where.push("status <> 'resolved'");
  else if (status !== 'all') {
    where.push('status = ?');
    params.push(status);
  }
  if (filter.policyId) {
    where.push('policy_id = ?');
    params.push(filter.policyId);
  }
  const rows = await q<any>(
    `SELECT * FROM policy_violation ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY last_seen_at DESC, id DESC ${limitClause(filter.limit ?? 500, 1000)}`,
    ...params,
  );
  return rows.map(toViolation);
}

export async function getViolation(id: number): Promise<ViolationRow | null> {
  const rows = await q<any>('SELECT * FROM policy_violation WHERE id = ?', id);
  return rows[0] ? toViolation(rows[0]) : null;
}

export async function insertViolations(
  findings: PolicyFinding[],
  snapshotId: number,
  now: number,
): Promise<void> {
  for (const part of chunk(findings, 50)) {
    await exec(
      `INSERT INTO policy_violation (policy_id, dedupe_key, snapshot_id, status, actor_type, actor_key,
        actor_label, space_key, permission_key, why_json, first_seen_at, last_seen_at)
       VALUES ${placeholders(part.length, 12)}
       ON DUPLICATE KEY UPDATE last_seen_at = VALUES(last_seen_at), snapshot_id = VALUES(snapshot_id),
        why_json = VALUES(why_json), actor_label = VALUES(actor_label)`,
      ...part.flatMap((f) => [
        f.policyId,
        f.dedupeKey,
        snapshotId,
        'open',
        f.actorType,
        f.actorKey.slice(0, 160),
        f.actorLabel.slice(0, 255),
        f.spaceKey,
        f.permissionKey,
        JSON.stringify(f.why).slice(0, 60000),
        now,
        now,
      ]),
    );
  }
}

export async function refreshViolation(
  id: number,
  f: PolicyFinding,
  snapshotId: number,
  now: number,
  reopen: boolean,
): Promise<void> {
  if (reopen) {
    await exec(
      `UPDATE policy_violation SET status = 'open', resolved_at = NULL, snapshot_id = ?, last_seen_at = ?,
        why_json = ?, actor_label = ? WHERE id = ?`,
      snapshotId,
      now,
      JSON.stringify(f.why).slice(0, 60000),
      f.actorLabel.slice(0, 255),
      id,
    );
    return;
  }
  await exec(
    `UPDATE policy_violation SET snapshot_id = ?, last_seen_at = ?, why_json = ?, actor_label = ? WHERE id = ?`,
    snapshotId,
    now,
    JSON.stringify(f.why).slice(0, 60000),
    f.actorLabel.slice(0, 255),
    id,
  );
}

export async function resolveViolations(ids: number[], now: number): Promise<void> {
  for (const part of chunk(ids, 100)) {
    await exec(
      `UPDATE policy_violation SET status = 'resolved', resolved_at = ? WHERE id IN (${part.map(() => '?').join(', ')})`,
      now,
      ...part,
    );
  }
}

/** Resolve open violations of policies that are disabled or deleted. */
export async function resolveViolationsOutside(policyIds: string[], now: number): Promise<void> {
  if (!policyIds.length) {
    await exec(
      "UPDATE policy_violation SET status = 'resolved', resolved_at = ? WHERE status <> 'resolved'",
      now,
    );
    return;
  }
  await exec(
    `UPDATE policy_violation SET status = 'resolved', resolved_at = ? WHERE status <> 'resolved'
      AND policy_id NOT IN (${policyIds.map(() => '?').join(', ')})`,
    now,
    ...policyIds,
  );
}

export async function setViolationStatus(
  id: number,
  status: 'open' | 'acknowledged',
): Promise<void> {
  await exec(
    "UPDATE policy_violation SET status = ? WHERE id = ? AND status <> 'resolved'",
    status,
    id,
  );
}

export async function linkViolationIssue(id: number, issueKey: string, now: number): Promise<void> {
  await exec(
    'UPDATE policy_violation SET issue_key = ?, issue_created_at = ? WHERE id = ? AND issue_key IS NULL',
    issueKey.slice(0, 64),
    now,
    id,
  );
}

export interface PolicyRunInfo {
  at: number;
  snapshotSeq: number;
  trigger: 'scheduled' | 'snapshot' | 'manual';
  policies: number;
  open: number;
  opened: number;
  resolved: number;
  issuesCreated: number;
}

export const POLICY_RUN_KEY = 'policy:last-run';

export const getPolicyRun = () => kvGet<PolicyRunInfo>(POLICY_RUN_KEY);
export const setPolicyRun = (info: PolicyRunInfo) => kvSet(POLICY_RUN_KEY, info);

export interface WorkItemSettings {
  /** Opt-in master switch. Default off: AccessRadar stays read-only. */
  enabled: boolean;
  projectKey: string;
  issueType: string;
  labels: string[];
  /** Nightly auto-create for newly opened violations of policies with auto-create on. */
  autoCreate: boolean;
}

export const DEFAULT_WORK_ITEMS: WorkItemSettings = {
  enabled: false,
  projectKey: '',
  issueType: 'Task',
  labels: ['accessradar', 'access-policy'],
  autoCreate: false,
};

export const WORK_ITEMS_KEY = 'policy:work-items';

export function sanitizeWorkItems(input: unknown, base = DEFAULT_WORK_ITEMS): WorkItemSettings {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const projectKey =
    typeof i.projectKey === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(i.projectKey.trim())
      ? i.projectKey.trim().toUpperCase()
      : i.projectKey === ''
        ? ''
        : base.projectKey;
  const issueType =
    typeof i.issueType === 'string' && i.issueType.trim() && i.issueType.trim().length <= 60
      ? i.issueType.trim()
      : base.issueType;
  const labels = Array.isArray(i.labels)
    ? [
        ...new Set(
          i.labels
            .filter((l): l is string => typeof l === 'string')
            .map((l) => l.trim())
            .filter((l) => /^[^\s,]{1,255}$/.test(l)),
        ),
      ].slice(0, 10)
    : base.labels;
  return {
    enabled: typeof i.enabled === 'boolean' ? i.enabled : base.enabled,
    projectKey,
    issueType,
    labels,
    autoCreate: typeof i.autoCreate === 'boolean' ? i.autoCreate : base.autoCreate,
  };
}

export async function getWorkItems(): Promise<WorkItemSettings> {
  const stored = await kvGet<Partial<WorkItemSettings>>(WORK_ITEMS_KEY);
  return sanitizeWorkItems(stored ?? {}, DEFAULT_WORK_ITEMS);
}

export async function saveWorkItems(input: unknown): Promise<WorkItemSettings> {
  const next = sanitizeWorkItems(input, await getWorkItems());
  await kvSet(WORK_ITEMS_KEY, next);
  return next;
}
