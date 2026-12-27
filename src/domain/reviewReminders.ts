/**
 * Review reminder notices shown on the Space settings > Access review page.
 *
 * The reminder job stores one notice per reminder (due in 7, 3 and 1 days) and one more for every
 * day a review stays overdue, so a single review can pile up many banners. The page shows at most
 * one banner per review: an overdue notice wins over an upcoming one, and the newest wins ties.
 * Pure, no I/O.
 */

export interface ReminderNoticeLike {
  id: number;
  kind: string;
  refId: string | null;
  createdAt: number;
}

export const REVIEW_REMINDER_KINDS = ['reminder', 'overdue'] as const;

export function isReviewReminder(kind: string): boolean {
  return (REVIEW_REMINDER_KINDS as readonly string[]).includes(kind);
}

function rank(kind: string): number {
  return kind === 'overdue' ? 2 : 1;
}

/** True when `a` should be shown instead of `b` for the same review. */
function preferred(a: ReminderNoticeLike, b: ReminderNoticeLike): boolean {
  if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) > rank(b.kind);
  if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt;
  return a.id > b.id;
}

/**
 * Keeps at most one reminder/overdue notice per review (refId). Other notices, and reminders
 * without a review reference, pass through unchanged. The input order is preserved.
 */
export function dedupeReviewReminders<T extends ReminderNoticeLike>(items: T[]): T[] {
  const best = new Map<string, T>();
  for (const n of items) {
    if (!isReviewReminder(n.kind) || !n.refId) continue;
    const prev = best.get(n.refId);
    if (!prev || preferred(n, prev)) best.set(n.refId, n);
  }
  const keep = new Set([...best.values()].map((n) => n.id));
  return items.filter((n) => !isReviewReminder(n.kind) || !n.refId || keep.has(n.id));
}

/**
 * Ids to dismiss together with `target`: for a review reminder, every undismissed reminder or
 * overdue notice of the same review, so Dismiss never reveals the next duplicate.
 */
export function reminderGroupIds<T extends ReminderNoticeLike>(target: T, items: T[]): number[] {
  if (!isReviewReminder(target.kind) || !target.refId) return [target.id];
  const ids = items
    .filter((n) => isReviewReminder(n.kind) && n.refId === target.refId)
    .map((n) => n.id);
  return ids.includes(target.id) ? ids : [target.id, ...ids];
}
