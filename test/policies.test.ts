import { describe, expect, it, vi, beforeEach } from 'vitest';
import { buildState } from '../src/engine/state';
import {
  dedupeKey,
  diffViolations,
  evaluatePolicies,
  type PolicyRule,
} from '../src/engine/policies';
import { siteFacts } from './fixtures';
import { featureFlags } from '../src/domain/edition';

const state = () => buildState(siteFacts());

const rule = (p: Partial<PolicyRule>): PolicyRule => ({
  id: 'p-1',
  name: 'Rule',
  description: null,
  ruleType: 'forbidden_actor_space',
  severity: 'high',
  spaceKey: 'ALPHA',
  permissionKey: null,
  targetAccountId: null,
  targetGroupName: null,
  allowedGroups: [],
  maxCount: null,
  enabled: true,
  autoCreateIssue: false,
  ...p,
});

describe('expected-access policy evaluator', () => {
  it('flags a named user with forbidden access and records the grant path', () => {
    const { findings } = evaluatePolicies(state(), [rule({ targetAccountId: 'dave' })]);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.actorKey).toBe('user:dave');
    expect(findings[0]!.spaceKey).toBe('ALPHA');
    expect(findings[0]!.why.paths.some((p) => p.path.includes('named user'))).toBe(true);
  });

  it('flags members of a target group', () => {
    const { findings } = evaluatePolicies(state(), [
      rule({ targetGroupName: 'devs', permissionKey: 'CREATE_ISSUES' }),
    ]);
    expect(findings.map((f) => f.actorKey)).toContain('user:alice');
  });

  it('allowlist-only space flags actors outside the allowed groups, including anonymous', () => {
    const { findings } = evaluatePolicies(state(), [
      rule({ ruleType: 'allowed_groups_only_space', allowedGroups: ['jira-users'] }),
    ]);
    const keys = findings.map((f) => f.actorKey);
    expect(keys).not.toContain('user:bob');
    expect(keys).toContain('anonymous');
    expect(keys).toContain('user:dave');
  });

  it('forbidden permission respects the allowlist and the space scope', () => {
    const { findings } = evaluatePolicies(state(), [
      rule({
        ruleType: 'forbidden_permission',
        spaceKey: null,
        permissionKey: 'ADMINISTER_PROJECTS',
        allowedGroups: ['jira-admins'],
      }),
    ]);
    const keys = findings.map((f) => f.actorKey);
    expect(keys).toContain('user:dave');
    expect(keys).not.toContain('user:bob');
    for (const f of findings) expect(f.permissionKey).toBe('ADMINISTER_PROJECTS');
  });

  it('site admin cap flags current admins with their admin groups only above the cap', () => {
    const over = evaluatePolicies(state(), [
      rule({ ruleType: 'max_site_admins', spaceKey: null, maxCount: 0 }),
    ]).findings;
    expect(over.map((f) => f.actorKey)).toEqual(['user:bob']);
    expect(over[0]!.why.adminGroups).toEqual(['jira-admins']);
    expect(over[0]!.why.paths[0]!.path).toContain('site admin access');
    const ok = evaluatePolicies(state(), [
      rule({ ruleType: 'max_site_admins', spaceKey: null, maxCount: 1 }),
    ]).findings;
    expect(ok).toHaveLength(0);
  });

  it('skips disabled policies and policies whose space is not in the snapshot', () => {
    expect(evaluatePolicies(state(), [rule({ enabled: false, targetAccountId: 'dave' })])).toEqual({
      findings: [],
      evaluated: [],
    });
    const missing = evaluatePolicies(state(), [
      rule({ spaceKey: 'NOPE', targetAccountId: 'dave' }),
    ]);
    expect(missing.findings).toHaveLength(0);
  });

  it('builds a stable dedupe key from policy, actor, space and permission', () => {
    expect(dedupeKey('a', 'user:x', 'S', null)).toBe(dedupeKey('a', 'user:x', 'S', null));
    expect(dedupeKey('a', 'user:x', 'S', null)).not.toBe(dedupeKey('a', 'user:x', 'T', null));
    expect(dedupeKey('a', 'user:x', null, null)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('violation diff across runs', () => {
  const f = (key: string, policyId = 'p-1') =>
    ({ policyId, dedupeKey: key, actorKey: key }) as never;
  it('keeps existing rows, inserts new ones and resolves disappeared ones', () => {
    const d = diffViolations(
      [
        { id: 1, dedupeKey: 'a', policyId: 'p-1', status: 'acknowledged' },
        { id: 2, dedupeKey: 'gone', policyId: 'p-1', status: 'open' },
        { id: 3, dedupeKey: 'back', policyId: 'p-1', status: 'resolved' },
        { id: 4, dedupeKey: 'other', policyId: 'p-2', status: 'open' },
      ],
      [f('a'), f('back'), f('new')],
      ['p-1'],
    );
    expect(d.insert.map((x) => x.dedupeKey)).toEqual(['new']);
    expect(d.update).toEqual([
      expect.objectContaining({ id: 1, reopen: false }),
      expect.objectContaining({ id: 3, reopen: true }),
    ]);
    expect(d.resolve).toEqual([2]);
  });
});

describe('edition gating (CMO: both features are Advanced)', () => {
  it('policy rules and Jira work items are off on Standard and on in Advanced', () => {
    expect(featureFlags('standard').policyRules).toBe(false);
    expect(featureFlags('standard').jiraWorkItems).toBe(false);
    expect(featureFlags('advanced').policyRules).toBe(true);
    expect(featureFlags('advanced').jiraWorkItems).toBe(true);
  });
});

// ---------- service: Jira work item creator and server-side edition gate ----------
const jira = vi.hoisted(() => ({ requestJira: vi.fn() }));
const db = vi.hoisted(() => ({
  linked: [] as Array<[number, string]>,
  violation: null as any,
}));
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira: jira.requestJira }) },
  route: (s: TemplateStringsArray, ...v: unknown[]) =>
    s.reduce((a, p, i) => a + p + (v[i] ?? ''), ''),
}));
vi.mock('../src/db/audit', () => ({ audit: vi.fn(async () => undefined), listAudit: vi.fn() }));
vi.mock('../src/db/policies', async (orig) => ({
  ...(await orig<typeof import('../src/db/policies')>()),
  getViolation: async () => db.violation,
  getPolicy: async () => ({ id: 'p-1', name: 'Rule', severity: 'high', ruleType: 'x' }),
  getWorkItems: async () => ({
    enabled: true,
    projectKey: 'ARTEST',
    issueType: 'Task',
    labels: ['accessradar'],
    autoCreate: false,
  }),
  linkViolationIssue: async (id: number, key: string) => void db.linked.push([id, key]),
}));

import {
  sanitizePolicyInput,
  violationCreateIssue,
  policiesEvaluate,
  policySave,
} from '../src/api/policies';

const edition = (e: 'standard' | 'advanced') => ({ features: featureFlags(e) }) as never;

describe('Jira work items for violations', () => {
  beforeEach(() => {
    jira.requestJira.mockReset();
    db.linked = [];
    db.violation = {
      id: 7,
      policyId: 'p-1',
      snapshotId: 3,
      status: 'open',
      actorKey: 'user:dave',
      actorLabel: 'Dave',
      spaceKey: 'ALPHA',
      permissionKey: 'ADMINISTER_PROJECTS',
      why: {
        rule: 'x',
        paths: [{ permission: 'ADMINISTER_PROJECTS', path: 'named user', code: 'user' }],
      },
      issueKey: null,
    };
  });

  it('creates an issue with the why path and links it', async () => {
    jira.requestJira.mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ key: 'ARTEST-5' }),
    });
    const r = await violationCreateIssue({ id: 7 }, 'admin', edition('advanced'));
    expect(r).toEqual({ issueKey: 'ARTEST-5', existing: false });
    const body = JSON.parse(jira.requestJira.mock.calls[0]![1].body);
    expect(body.fields.project.key).toBe('ARTEST');
    expect(JSON.stringify(body.fields.description)).toContain('named user');
    expect(db.linked).toEqual([[7, 'ARTEST-5']]);
  });

  it('never creates a duplicate for an already linked violation', async () => {
    db.violation.issueKey = 'ARTEST-1';
    const r = await violationCreateIssue({ id: 7 }, 'admin', edition('advanced'));
    expect(r).toEqual({ issueKey: 'ARTEST-1', existing: true });
    expect(jira.requestJira).not.toHaveBeenCalled();
  });

  it('maps 403 and 400 to clear errors', async () => {
    jira.requestJira.mockResolvedValue({ ok: false, status: 403 });
    await expect(violationCreateIssue({ id: 7 }, 'admin', edition('advanced'))).rejects.toThrow(
      /not allowed to create work items/,
    );
    jira.requestJira.mockResolvedValue({ ok: false, status: 400 });
    await expect(violationCreateIssue({ id: 7 }, 'admin', edition('advanced'))).rejects.toThrow(
      /rejected the work item/,
    );
    expect(db.linked).toEqual([]);
  });

  it('refuses on Standard on the server', async () => {
    await expect(violationCreateIssue({ id: 7 }, 'admin', edition('standard'))).rejects.toThrow(
      /Advanced/,
    );
    await expect(policySave({ name: 'x' }, 'admin', edition('standard'))).rejects.toThrow(
      /Advanced/,
    );
    await expect(policiesEvaluate('admin', edition('standard'))).rejects.toThrow(/Advanced/);
    expect(jira.requestJira).not.toHaveBeenCalled();
  });
});

describe('policy input validation', () => {
  it('normalises keys and rejects incomplete rules', () => {
    const p = sanitizePolicyInput({
      name: ' Finance ',
      ruleType: 'allowed_groups_only_space',
      spaceKey: 'pay',
      allowedGroups: ['finance', 'finance '],
    });
    expect(p.name).toBe('Finance');
    expect(p.spaceKey).toBe('PAY');
    expect(p.allowedGroups).toEqual(['finance']);
    expect(() => sanitizePolicyInput({ name: 'x', ruleType: 'max_site_admins' })).toThrow();
    expect(() => sanitizePolicyInput({ name: 'x', ruleType: 'forbidden_permission' })).toThrow();
  });
});
