import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A fake Forge SQL: records every statement and answers through `answer`. */
const { log, state } = vi.hoisted(() => ({
  log: [] as Array<{ sql: string; params: unknown[] }>,
  state: { answer: (() => []) as (sql: string, params: unknown[]) => unknown },
}));

vi.mock('@forge/sql', () => {
  const sql = {
    prepare: (query: string) => ({
      bindParams: (...params: unknown[]) => ({
        execute: async () => {
          log.push({ sql: query.replace(/\s+/g, ' ').trim(), params });
          return { rows: state.answer(query, params) };
        },
      }),
    }),
  };
  return { sql, default: sql, migrationRunner: {} };
});

import { listReviews, deleteDraftReview } from '../src/db/reviews';
import { applyRetention } from '../src/db/snapshots';
import { DELETE_BATCH, deleteBatched } from '../src/db/sql';
import { pseudonymize } from '../src/privacy';

beforeEach(() => {
  log.length = 0;
  state.answer = () => [];
});

const affected = (n: number) => ({ affectedRows: n });

describe('deleteBatched', () => {
  it('appends LIMIT and stops at the first short batch', async () => {
    const batches = [DELETE_BATCH, DELETE_BATCH, 17];
    state.answer = () => affected(batches.shift() ?? 0);
    const r = await deleteBatched('DELETE FROM fact WHERE last_seen < ?', [5]);
    expect(r).toEqual({ rows: 2 * DELETE_BATCH + 17, more: false });
    expect(log).toHaveLength(3);
    expect(log[0]).toEqual({
      sql: `DELETE FROM fact WHERE last_seen < ? LIMIT ${DELETE_BATCH}`,
      params: [5],
    });
  });

  it('stops at the batch cap and reports that rows may remain', async () => {
    state.answer = () => affected(DELETE_BATCH);
    const r = await deleteBatched('DELETE FROM fact WHERE last_seen < ?', [5], { maxBatches: 4 });
    expect(r).toEqual({ rows: 4 * DELETE_BATCH, more: true });
    expect(log).toHaveLength(4);
  });

  it('stops when the time budget is used up', async () => {
    state.answer = () => affected(DELETE_BATCH);
    const r = await deleteBatched('DELETE FROM x WHERE a = ?', [1], { budgetMs: -1 });
    expect(r.more).toBe(true);
    expect(log).toHaveLength(1);
  });

  it('never builds a batch larger than the DML-safe size', async () => {
    state.answer = () => affected(0);
    await deleteBatched('DELETE FROM x WHERE a = ?', [1], { batch: 10_000_000 });
    expect(log[0].sql.endsWith(`LIMIT ${DELETE_BATCH}`)).toBe(true);
  });
});

describe('listReviews', () => {
  const review = (id: string) => ({
    id,
    name: id,
    scope_json: '{}',
    key_perms: '[]',
    base_seq: 1,
    compare_seq: null,
    status: 'draft',
    created_by: 'a',
    created_at: 1,
    due_at: null,
    item_count: 3,
    engine_version: '1',
    signature_version: 1,
  });

  it('counts decisions only for the listed reviews and keeps the numbers', async () => {
    state.answer = (sql) =>
      sql.includes('FROM review ORDER BY')
        ? [review('r1'), review('r2')]
        : [{ review_id: 'r2', decided: 2, flagged: 1 }];
    const out = await listReviews();
    const counts = log.find((l) => l.sql.includes('FROM review_item'))!;
    expect(counts.sql).toContain('WHERE review_id IN (?, ?)');
    expect(counts.params).toEqual(['r1', 'r2']);
    expect(out.map((r) => [r.id, r.decided, r.flagged])).toEqual([
      ['r1', 0, 0],
      ['r2', 2, 1],
    ]);
  });

  it('skips the count query when there are no reviews', async () => {
    await listReviews();
    expect(log.some((l) => l.sql.includes('review_item'))).toBe(false);
  });
});

describe('deleteDraftReview', () => {
  it('deletes the items in bounded batches', async () => {
    const items = [DELETE_BATCH, 40];
    state.answer = (sql) =>
      sql.startsWith('DELETE FROM review_item') ? affected(items.shift() ?? 0) : affected(1);
    expect(await deleteDraftReview('r1')).toBe(true);
    const itemDeletes = log.filter((l) => l.sql.startsWith('DELETE FROM review_item'));
    expect(itemDeletes).toHaveLength(2);
    expect(itemDeletes.every((l) => l.sql.endsWith(`LIMIT ${DELETE_BATCH}`))).toBe(true);
  });
});

describe('pseudonymize', () => {
  it('updates staged person rows through the stage primary key (seq, kind, fkey)', async () => {
    state.answer = (sql) => (sql.includes('FROM snap') ? [{ seq: 7 }] : []);
    await pseudonymize(['acc-1', 'acc-2']);
    const updates = log.filter((l) => l.sql.startsWith('UPDATE stage'));
    expect(updates).toHaveLength(2);
    for (const u of updates) {
      expect(u.sql).toContain('WHERE seq = ? AND kind =');
      expect(u.params[1]).toBe(7);
    }
  });

  it('does not touch stage when no snapshot is being collected', async () => {
    await pseudonymize(['acc-1']);
    expect(log.some((l) => l.sql.startsWith('UPDATE stage'))).toBe(false);
  });
});

describe('applyRetention', () => {
  it('deletes orphaned facts and stage rows in LIMITed batches', async () => {
    state.answer = (sql) => {
      if (sql.includes('seq NOT IN')) return [{ seq: 1 }, { seq: 2 }];
      if (sql.includes('SELECT seq FROM snap ORDER BY seq')) return [{ seq: 5 }, { seq: 9 }];
      if (sql.includes('status IN')) return [{ seq: 9, status: 'complete' }];
      if (sql.startsWith('DELETE FROM fact WHERE last_seen')) return affected(10);
      return affected(0);
    };
    const out = await applyRetention(90);
    expect(out.snapshots).toBe(2);
    const deletes = log.filter((l) => /^DELETE FROM (fact|stage)/.test(l.sql));
    expect(deletes.length).toBeGreaterThanOrEqual(3);
    for (const d of deletes) expect(d.sql).toMatch(/ LIMIT \d+$/);
  });
});
