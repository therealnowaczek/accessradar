import { asLocalDate } from './format';
import { describe, expect, it, vi } from 'vitest';
import { batchSize, eligible, stillCurrent, writeBatches, type Target } from './reviewBatch';

const row: Target = {
  idx: 0,
  itemKey: 'A',
  decision: null,
  note: null,
  expiresAt: null,
  decidedAt: null,
  change: 'unchanged',
};
describe('Access review decisions', () => {
  it('only offers eligible rows and keeps assigned bulk actions for outstanding decisions', () => {
    for (const assigned of [false, true]) {
      expect(eligible(row, assigned)).toBe(true);
      expect(eligible({ ...row, change: 'removed' }, assigned)).toBe(false);
      expect(eligible({ ...row, recheck: { currentPermissions: ['A'] } }, assigned)).toBe(false);
      expect(eligible({ ...row, decision: 'revoke' }, assigned)).toBe(!assigned);
    }
  });
  it('refuses a stale or ambiguous selection before writing', () => {
    expect(stillCurrent([row], [{ ...row }])).toBe(true);
    expect(stillCurrent([row, row], [row])).toBe(false);
    expect(stillCurrent([row], [])).toBe(false);
    for (const patch of [
      { itemKey: 'B' },
      { note: 'other' },
      { decidedAt: 123 },
      { recheck: { currentPermissions: [] } },
      { expiresAt: 234 },
    ])
      expect(stillCurrent([row], [{ ...row, ...patch }])).toBe(false);
  });
  it('submits 417 selected rows exactly once including the last short batch', async () => {
    const ids = Array.from({ length: 417 }, (_, i) => i * 2);
    const sent: number[] = [];
    const progress: number[] = [];
    const result = await writeBatches(
      ids,
      async (batch) => {
        sent.push(...batch);
        return { changed: batch.length };
      },
      (n) => progress.push(n),
    );
    expect(result).toEqual({ complete: true, done: 417 });
    expect(sent).toEqual(ids);
    expect(progress).toEqual([100, 200, 300, 400, 417]);
  });
  it('stops at the first missing receipt without counting or retrying it', async () => {
    for (const failed of [0, 1, 2]) {
      const send = vi.fn(async (batch: number[]) => {
        if (batch[0] === failed * batchSize) throw new Error('interrupted');
        return { changed: batch.length };
      });
      const result = await writeBatches(
        Array.from({ length: 417 }, (_, i) => i),
        send,
        vi.fn(),
      );
      expect(result).toEqual({ complete: false, done: batchSize * failed });
      expect(send).toHaveBeenCalledTimes(failed + 1);
    }
  });
  it('blocks empty, invalid or duplicated ids and mismatched counts', async () => {
    const send = vi.fn(async () => ({ changed: 2 }));
    for (const ids of [[], [-1], [1.5], [1, 1]])
      expect((await writeBatches(ids, send, vi.fn())).complete).toBe(false);
    expect(send).not.toHaveBeenCalled();
    for (const ids of [[1], [1, 2, 3]])
      expect(await writeBatches(ids, send, vi.fn())).toEqual({ complete: false, done: 0 });
  });
  it('preserves the local calendar day of an existing exception', () => {
    const midnight = Date.UTC(2027, 0, 1, 1);
    expect(asLocalDate(midnight, 'America/Los_Angeles')).toBe('2026-12-31');
    expect(asLocalDate(midnight, 'Asia/Tokyo')).toBe('2027-01-01');
  });
});
