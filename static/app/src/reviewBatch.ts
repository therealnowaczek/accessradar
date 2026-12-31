import type { ReviewItem } from './api';

export type Action = NonNullable<ReviewItem['decision']>;
export type Target = Pick<
  ReviewItem,
  'idx' | 'itemKey' | 'decision' | 'note' | 'expiresAt' | 'decidedAt' | 'change' | 'recheck'
>;

export function eligible(item: Target, assigned: boolean) {
  return item.change !== 'removed' && !item.recheck && (!assigned || !item.decision);
}

/** Match a fresh read against the exact records the person reviewed, including a previous note. */
export function stillCurrent(picked: Target[], fresh: Target[]) {
  const byId = new Map(fresh.map((row) => [row.idx, row]));
  return (
    picked.length > 0 &&
    new Set(picked.map((row) => row.idx)).size === picked.length &&
    picked.every((row) => {
      const current = byId.get(row.idx);
      return (
        current &&
        current.itemKey === row.itemKey &&
        current.change === row.change &&
        current.change !== 'removed' &&
        current.decision === row.decision &&
        current.note === row.note &&
        current.decidedAt === row.decidedAt &&
        current.expiresAt === row.expiresAt &&
        JSON.stringify(current.recheck ?? null) === JSON.stringify(row.recheck ?? null)
      );
    })
  );
}

export type Receipt = { changed: number };
export const batchSize = 100;

/** A failed request may already have saved changes. Never replay it or estimate a count. */
export async function writeBatches(
  ids: number[],
  send: (batch: number[]) => Promise<Receipt>,
  report: (done: number) => void,
) {
  let done = 0;
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !Number.isSafeInteger(id) || id < 0)
  )
    return { complete: false, done };
  while (done < ids.length) {
    const next = ids.slice(done, done + batchSize);
    try {
      const receipt = await send(next);
      if (receipt?.changed !== next.length) return { complete: false, done };
    } catch {
      return { complete: false, done };
    }
    done += next.length;
    report(done);
  }
  return { complete: true, done };
}
