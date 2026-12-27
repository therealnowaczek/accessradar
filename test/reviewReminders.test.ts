import { describe, expect, it } from 'vitest';
import {
  dedupeReviewReminders,
  isReviewReminder,
  reminderGroupIds,
} from '../src/domain/reviewReminders';

const n = (id: number, kind: string, refId: string | null, createdAt = id) => ({
  id,
  kind,
  refId,
  createdAt,
});

describe('dedupeReviewReminders', () => {
  it('shows one banner per review and lets overdue win over upcoming reminders', () => {
    // Newest first, as listNotices returns them: 3 upcoming, then 5 overdue for the same review.
    const items = [
      n(8, 'reminder', 'r1'),
      n(7, 'reminder', 'r1'),
      n(6, 'reminder', 'r1'),
      n(5, 'overdue', 'r1'),
      n(4, 'overdue', 'r1'),
      n(3, 'overdue', 'r1'),
      n(2, 'overdue', 'r1'),
      n(1, 'overdue', 'r1'),
    ];
    expect(dedupeReviewReminders(items).map((x) => x.id)).toEqual([5]);
  });

  it('keeps the newest notice when several have the same urgency', () => {
    const items = [
      n(3, 'overdue', 'r1', 300),
      n(2, 'overdue', 'r1', 200),
      n(9, 'reminder', 'r1', 900),
    ];
    expect(dedupeReviewReminders(items).map((x) => x.id)).toEqual([3]);
  });

  it('keeps one banner per distinct review and leaves other notices alone', () => {
    const items = [
      n(6, 'overdue', 'r2'),
      n(5, 'reminder', 'r2'),
      n(4, 'alert:new-admin', 'r1'),
      n(3, 'overdue', 'r1'),
      n(2, 'reminder', 'r1'),
      n(1, 'reminder', null),
    ];
    expect(dedupeReviewReminders(items).map((x) => x.id)).toEqual([6, 4, 3, 1]);
  });

  it('returns an empty list unchanged', () => {
    expect(dedupeReviewReminders([])).toEqual([]);
  });
});

describe('reminderGroupIds', () => {
  const items = [
    n(5, 'overdue', 'r1'),
    n(4, 'overdue', 'r1'),
    n(3, 'reminder', 'r1'),
    n(2, 'overdue', 'r2'),
    n(1, 'info', 'r1'),
  ];

  it('dismisses every reminder and overdue duplicate of the same review', () => {
    expect(reminderGroupIds(items[0]!, items).sort()).toEqual([3, 4, 5]);
  });

  it('dismisses only the notice itself for other kinds', () => {
    expect(reminderGroupIds(items[4]!, items)).toEqual([1]);
  });

  it('recognises the reminder kinds', () => {
    expect(isReviewReminder('reminder')).toBe(true);
    expect(isReviewReminder('overdue')).toBe(true);
    expect(isReviewReminder('alert:new-admin')).toBe(false);
  });
});
