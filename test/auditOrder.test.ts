import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ q: vi.fn() }));
vi.mock('../src/db/sql', async (orig) => ({
  ...(await orig<typeof import('../src/db/sql')>()),
  q: m.q,
}));

import { listAudit } from '../src/db/audit';

/**
 * R-15.1 (v2.0): Forge SQL (TiDB) auto-increment ids are not strictly monotonic, so the
 * user-facing Activity list must be ordered by its timestamp first, with id only as tiebreaker.
 */
describe('listAudit chronological order (R-15.1)', () => {
  beforeEach(() => m.q.mockReset());

  it('orders by the timestamp column first, then id', async () => {
    m.q.mockResolvedValue([]);
    await listAudit(200);
    const sqlText = String(m.q.mock.calls[0][0]).replace(/\s+/g, ' ');
    expect(sqlText).toMatch(/FROM audit_event ORDER BY at DESC, id DESC LIMIT 200/);
    expect(sqlText).not.toMatch(/ORDER BY id DESC/);
  });

  it('maps rows and keeps the limit clamped', async () => {
    m.q.mockResolvedValue([
      { id: '9', at: '2000', actor: 'a', action: 'x', target: null, detail: '{"k":1}' },
      { id: 3, at: 1000, actor: 'b', action: 'y', target: 'r1', detail: null },
    ]);
    const rows = await listAudit(5000);
    expect(String(m.q.mock.calls[0][0])).toMatch(/LIMIT 1000/);
    expect(rows).toEqual([
      { id: 9, at: 2000, actor: 'a', action: 'x', target: null, detail: { k: 1 } },
      { id: 3, at: 1000, actor: 'b', action: 'y', target: 'r1', detail: null },
    ]);
  });
});
