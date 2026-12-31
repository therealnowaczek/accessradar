import { beforeEach, describe, expect, it, vi } from 'vitest';
import { campaignPreview, projectMyAssignment, reviewDetail } from '../src/api/service';
import { featureFlags } from '../src/domain/edition';
import { listExceptions } from '../src/db/exceptions';
import { listNotices } from '../src/db/notices';

const m = vi.hoisted(() => ({
  settings: vi.fn(),
  assignment: vi.fn(),
  facts: vi.fn(),
  query: vi.fn(),
  review: vi.fn(),
}));
vi.mock('@forge/api', () => ({ default: {}, route: () => '', getAppContext: () => ({}) }));
vi.mock('../src/lib/queue', () => ({ push: vi.fn() }));
vi.mock('../src/db/sql', async (orig) => ({
  ...(await orig<typeof import('../src/db/sql')>()),
  q: m.query,
}));
vi.mock('../src/db/settings', async (orig) => ({
  ...(await orig<typeof import('../src/db/settings')>()),
  getSettings: m.settings,
}));
vi.mock('../src/db/campaigns', async (orig) => ({
  ...(await orig<typeof import('../src/db/campaigns')>()),
  findOpenAssignmentForProject: m.assignment,
}));
vi.mock('../src/db/snapshots', async (orig) => ({
  ...(await orig<typeof import('../src/db/snapshots')>()),
  getSnapshot: async () => null,
  latestCommitted: async () => ({ seq: 1 }),
  loadFacts: m.facts,
}));
vi.mock('../src/db/reviews', async (orig) => ({
  ...(await orig<typeof import('../src/db/reviews')>()),
  getReview: m.review,
  getItems: async () => [],
}));

const id = '00000000-0000-4000-8000-000000000002';
const edition = {
  edition: 'advanced',
  source: 'license',
  features: featureFlags('advanced'),
  override: null,
  canOverride: false,
} as const;
beforeEach(() => {
  vi.clearAllMocks();
  m.query.mockResolvedValue([]);
  m.review.mockResolvedValue({
    id,
    baseSeq: 1,
    scope: { type: 'projects', ids: ['10'] },
    status: 'in_progress',
  });
  m.assignment.mockResolvedValue({ reviewId: id, assignee: 'lead', status: 'open' });
  m.settings.mockResolvedValue({ requireKeepNote: true, privateSetting: 'not-for-reviewers' });
  m.facts.mockResolvedValue([
    { kind: 'project', fkey: '10', attrs: { key: 'OPS', leadAccountId: 'lead' } },
    { kind: 'person', fkey: 'lead', attrs: { displayName: 'Alex' } },
  ]);
});
describe('Review UI data', () => {
  it.each([true, false])(
    'uses the same keep note rule for admin and reviewer (%s)',
    async (required) => {
      m.settings.mockResolvedValue({
        requireKeepNote: required,
        privateSetting: 'not-for-reviewers',
      });
      expect((await reviewDetail({ id })).requireKeepNote).toBe(required);
      const result = await projectMyAssignment('10', 'lead', 'assignee');
      expect(result).toMatchObject({
        access: 'assignee',
        requireKeepNote: required,
        review: { id, scopeLabels: ['OPS'] },
      });
      expect(result).not.toHaveProperty('settings');
      expect(JSON.stringify(result)).not.toContain('not-for-reviewers');
    },
  );
  it.each(['not-assigned', 'assignee'] as const)(
    'omits review data for a different account (%s)',
    async (access) => {
      const result = await projectMyAssignment('10', 'other', access);
      expect(result).toMatchObject({ access: 'not-assigned', review: null, items: [] });
      expect(result).not.toHaveProperty('requireKeepNote');
      expect(m.settings).not.toHaveBeenCalled();
      expect(m.review).not.toHaveBeenCalled();
    },
  );
  it.each([
    ['projectLead', 'Alex'],
    ['admin', null],
  ] as const)('resolves campaign preview labels for %s', async (delegateRule, assigneeName) => {
    const result = await campaignPreview(
      {
        name: 'Review',
        frequency: 'quarterly',
        startAt: Date.UTC(2027, 0, 1),
        scope: { type: 'site' },
        delegateRule,
      },
      edition,
    );
    expect(result.projects).toMatchObject([{ key: 'OPS', assigneeName }]);
  });
  it('orders tied dates consistently across pages', async () => {
    for (const page of [1, 2]) {
      await listExceptions({ page, pageSize: 20 });
      await listNotices({ page, pageSize: 20 });
    }
    const queries = m.query.mock.calls
      .map(([sql]) => String(sql))
      .filter((sql) => sql.startsWith('SELECT *'));
    expect(queries).toHaveLength(4);
    for (const [index, sql] of queries.entries()) {
      expect(sql).toContain(
        index % 2 === 0 ? 'ORDER BY expires_at ASC, id ASC' : 'ORDER BY created_at DESC, id DESC',
      );
      expect(sql).toContain(index < 2 ? 'OFFSET 0' : 'OFFSET 20');
    }
  });
});
