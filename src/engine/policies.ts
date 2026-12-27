/**
 * Expected-access policy rules (Feature Parity Plus, Advanced). Pure evaluation against one
 * stored snapshot's access model: no Jira calls. Every violation carries the exact grant path
 * ("why") built with the same resolver and describePath used by the access views.
 */
import { createHash } from 'node:crypto';
import {
  describePath,
  pathCode,
  resolveAll,
  subjectKey,
  type EffectiveAccess,
  type Subject,
} from './resolve';
import { adminAccounts, isAppAccount } from './risk';
import type { AccessState } from './state';

export const POLICY_RULE_TYPES = [
  'forbidden_actor_space',
  'allowed_groups_only_space',
  'forbidden_permission',
  'max_site_admins',
] as const;
export type PolicyRuleType = (typeof POLICY_RULE_TYPES)[number];

export const POLICY_SEVERITIES = ['low', 'medium', 'high'] as const;
export type PolicySeverity = (typeof POLICY_SEVERITIES)[number];

export interface PolicyRule {
  id: string;
  name: string;
  description: string | null;
  ruleType: PolicyRuleType;
  severity: PolicySeverity;
  spaceKey: string | null;
  permissionKey: string | null;
  targetAccountId: string | null;
  targetGroupName: string | null;
  allowedGroups: string[];
  maxCount: number | null;
  enabled: boolean;
  autoCreateIssue: boolean;
}

export interface WhyPath {
  permission: string;
  path: string;
  code: string;
}

export interface WhyDetail {
  rule: PolicyRuleType;
  paths: WhyPath[];
  /** Groups that grant site admin (max_site_admins). */
  adminGroups?: string[];
  /** Site admin count and cap (max_site_admins). */
  adminCount?: number;
  maxCount?: number;
  partial?: boolean;
}

export interface PolicyFinding {
  policyId: string;
  dedupeKey: string;
  actorType: 'user' | 'group' | 'anonymous' | 'conditional';
  actorKey: string;
  actorLabel: string;
  spaceKey: string | null;
  permissionKey: string | null;
  why: WhyDetail;
}

export function dedupeKey(
  policyId: string,
  actorKey: string,
  spaceKey: string | null,
  permissionKey: string | null,
): string {
  return createHash('sha256')
    .update([policyId, actorKey, spaceKey ?? '', permissionKey ?? ''].join('\u0000'))
    .digest('hex');
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

function actorLabel(state: AccessState, subject: Subject): string {
  switch (subject.type) {
    case 'user':
      return state.persons.get(subject.accountId)?.displayName || subject.accountId;
    case 'group':
      return state.groups.get(subject.groupId)?.name ?? subject.groupId;
    case 'conditional':
      return subject.holderType;
    default:
      return 'Anonymous';
  }
}

/** Group ids (and names) an allowlist refers to, matched by id or by name, case-insensitive. */
function allowedGroupIds(state: AccessState, allowed: string[]): Set<string> {
  const wanted = new Set(allowed.map(norm).filter(Boolean));
  const ids = new Set<string>();
  for (const [id, g] of state.groups) {
    if (wanted.has(norm(id)) || wanted.has(norm(g.name))) ids.add(id);
  }
  for (const w of allowed) if (state.groups.has(w)) ids.add(w);
  return ids;
}

function inAllowedGroups(state: AccessState, subject: Subject, allowed: Set<string>): boolean {
  if (subject.type === 'group') return allowed.has(subject.groupId);
  if (subject.type !== 'user') return false;
  const groups = new Set(state.memberOf.get(subject.accountId) ?? []);
  for (const g of allowed) {
    if (groups.has(g)) return true;
    if ((state.groupMembers.get(g) ?? []).includes(subject.accountId)) return true;
  }
  return false;
}

function projectIdForKey(state: AccessState, key: string | null): string | null {
  if (!key) return null;
  for (const [id, p] of state.projects) if (norm(p.key) === norm(key)) return id;
  return null;
}

type Bucket = {
  subject: Subject;
  projectId: string | null;
  permission: string | null;
  paths: Map<string, WhyPath>;
  partial: boolean;
};

function collect(
  state: AccessState,
  entries: EffectiveAccess[],
  permissionFilter: string | null,
): Map<string, Bucket> {
  const out = new Map<string, Bucket>();
  for (const e of entries) {
    if (permissionFilter && e.permission !== permissionFilter) continue;
    const key = `${subjectKey(e.subject)}|${e.projectId}`;
    let b = out.get(key);
    if (!b) {
      out.set(
        key,
        (b = {
          subject: e.subject,
          projectId: e.projectId,
          permission: permissionFilter,
          paths: new Map(),
          partial: false,
        }),
      );
    }
    const code = pathCode(e.path);
    if (!b.paths.has(code))
      b.paths.set(code, { permission: e.permission, path: describePath(state, e.path), code });
    if (e.partial) b.partial = true;
  }
  return out;
}

function finding(
  state: AccessState,
  policy: PolicyRule,
  b: Bucket,
  extra: Partial<WhyDetail> = {},
): PolicyFinding {
  const actorKey = subjectKey(b.subject);
  const spaceKey = b.projectId ? (state.projects.get(b.projectId)?.key ?? b.projectId) : null;
  const permissionKey = b.permission;
  return {
    policyId: policy.id,
    dedupeKey: dedupeKey(policy.id, actorKey, spaceKey, permissionKey),
    actorType: b.subject.type,
    actorKey,
    actorLabel: actorLabel(state, b.subject),
    spaceKey,
    permissionKey,
    why: {
      rule: policy.ruleType,
      paths: [...b.paths.values()].sort((x, y) => x.code.localeCompare(y.code)).slice(0, 20),
      ...(b.partial ? { partial: true } : {}),
      ...extra,
    },
  };
}

function siteAdmins(state: AccessState, policy: PolicyRule): PolicyFinding[] {
  const admins = adminAccounts(state);
  const active = [...admins.entries()].filter(([id]) => {
    const p = state.persons.get(id);
    return (!p || p.active !== false) && !isAppAccount(state, id);
  });
  const max = policy.maxCount ?? 0;
  if (active.length <= max) return [];
  return active
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([accountId, groups]) => {
      const actorKey = `user:${accountId}`;
      return {
        policyId: policy.id,
        dedupeKey: dedupeKey(policy.id, actorKey, null, 'ADMINISTER'),
        actorType: 'user' as const,
        actorKey,
        actorLabel: state.persons.get(accountId)?.displayName || accountId,
        spaceKey: null,
        permissionKey: 'ADMINISTER',
        why: {
          rule: policy.ruleType,
          paths: groups.map((g) => ({
            permission: 'ADMINISTER',
            path: `group “${state.groups.get(g)?.name ?? g}” → site admin access`,
            code: `group:${g}>site-admin`,
          })),
          adminGroups: groups.map((g) => state.groups.get(g)?.name ?? g),
          adminCount: active.length,
          maxCount: max,
        },
      };
    });
}

/** Evaluate enabled policies against one snapshot. Disabled policies produce nothing. */
export function evaluatePolicies(
  state: AccessState,
  policies: PolicyRule[],
): { findings: PolicyFinding[]; evaluated: string[] } {
  const enabled = policies.filter((p) => p.enabled);
  if (!enabled.length) return { findings: [], evaluated: [] };
  const all = resolveAll(state);
  const findings: PolicyFinding[] = [];
  for (const policy of enabled) {
    if (policy.ruleType === 'max_site_admins') {
      findings.push(...siteAdmins(state, policy));
      continue;
    }
    const projectId = projectIdForKey(state, policy.spaceKey);
    if (policy.ruleType !== 'forbidden_permission' && !projectId) continue; // space not in snapshot
    if (policy.ruleType === 'forbidden_permission' && policy.spaceKey && !projectId) continue;
    const scoped = all.filter(
      (e) =>
        (!projectId || e.projectId === projectId) &&
        (policy.ruleType !== 'forbidden_permission' ||
          !policy.permissionKey ||
          e.permission === policy.permissionKey),
    );
    // Site-wide forbidden permission: one finding per actor across spaces is too coarse for the
    // why path, so keep one finding per actor and space.
    const buckets = collect(
      state,
      scoped,
      policy.ruleType === 'forbidden_permission'
        ? (policy.permissionKey ?? null)
        : policy.permissionKey,
    );
    const allowed = allowedGroupIds(state, policy.allowedGroups);
    for (const b of buckets.values()) {
      if (policy.ruleType === 'forbidden_actor_space') {
        if (policy.targetAccountId) {
          if (!(b.subject.type === 'user' && b.subject.accountId === policy.targetAccountId))
            continue;
        } else if (policy.targetGroupName) {
          const ids = allowedGroupIds(state, [policy.targetGroupName]);
          if (!inAllowedGroups(state, b.subject, ids)) continue;
        } else if (policy.allowedGroups.length && inAllowedGroups(state, b.subject, allowed)) {
          continue;
        }
      } else if (policy.ruleType === 'allowed_groups_only_space') {
        if (inAllowedGroups(state, b.subject, allowed)) continue;
      } else if (policy.ruleType === 'forbidden_permission') {
        if (policy.allowedGroups.length && inAllowedGroups(state, b.subject, allowed)) continue;
      }
      findings.push(finding(state, policy, b));
    }
  }
  return { findings, evaluated: enabled.map((p) => p.id) };
}

export type ViolationStatus = 'open' | 'acknowledged' | 'resolved';

export interface ExistingViolation {
  id: number;
  dedupeKey: string;
  policyId: string;
  status: ViolationStatus;
}

export interface ViolationDiff {
  insert: PolicyFinding[];
  /** Still present: refresh last_seen, snapshot and why; keep status and issue_key. */
  update: Array<{ id: number; finding: PolicyFinding; reopen: boolean }>;
  resolve: number[];
}

/**
 * Diff current findings against stored violations. Acknowledged stays acknowledged while the
 * violation persists; a resolved violation that comes back reopens as open (its issue_key stays).
 * Only violations of evaluated policies can be resolved.
 */
export function diffViolations(
  existing: ExistingViolation[],
  findings: PolicyFinding[],
  evaluatedPolicyIds: string[],
): ViolationDiff {
  const byKey = new Map(existing.map((e) => [e.dedupeKey, e]));
  const seen = new Set<string>();
  const out: ViolationDiff = { insert: [], update: [], resolve: [] };
  for (const f of findings) {
    if (seen.has(f.dedupeKey)) continue;
    seen.add(f.dedupeKey);
    const prev = byKey.get(f.dedupeKey);
    if (!prev) out.insert.push(f);
    else out.update.push({ id: prev.id, finding: f, reopen: prev.status === 'resolved' });
  }
  const evaluated = new Set(evaluatedPolicyIds);
  for (const e of existing) {
    if (e.status !== 'resolved' && evaluated.has(e.policyId) && !seen.has(e.dedupeKey))
      out.resolve.push(e.id);
  }
  return out;
}
