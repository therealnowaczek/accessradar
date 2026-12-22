/**
 * Deferred queue events for Forge Async Events cyclic invocation limit protection.
 * When a queue consumer hits `InvocationLimitReachedError` on `push()`, the continuation
 * event is persisted in the `kv` table and the tick gate is bumped so the next hourly
 * `ar-tick` (a fresh root invocation with cyclic depth 0) resumes it cleanly without
 * marking the snapshot or campaign run as failed.
 */
import { getCampaignRun } from '../db/campaigns';
import { kvGet, kvSet } from '../db/settings';
import { getSnapshot, updateSnapshot } from '../db/snapshots';
import { isInvocationLimitReachedError } from '../lib/errors';
import { push, type CollectEvent } from '../lib/queue';
import { bumpGate } from './gate';

export const DEFERRED_KEY = 'collector:deferred';
export const MAX_DEFERRED_EVENTS = 50;
export const DEFAULT_MAX_RESUME_PER_TICK = 10;

export interface DeferredCollectEntry {
  event: CollectEvent;
  deferredAt: number;
}

function eventKey(e: CollectEvent): string {
  return [
    e.step,
    e.snapshotSeq ?? '',
    e.batch ?? '',
    e.runId ?? '',
    e.cursor ?? '',
    e.seq ?? '',
    e.jobId ?? '',
  ].join('|');
}

function sanitizeDeferred(raw: unknown): DeferredCollectEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: DeferredCollectEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { event?: unknown; deferredAt?: unknown };
    if (!rec.event || typeof rec.event !== 'object') continue;
    const step = (rec.event as { step?: unknown }).step;
    if (typeof step !== 'string' || !step) continue;
    out.push({
      event: rec.event as CollectEvent,
      deferredAt: typeof rec.deferredAt === 'number' ? rec.deferredAt : Date.now(),
    });
  }
  return out;
}

export async function deferCollectEvent(
  event: CollectEvent,
  contextLabel: string = event.step,
  now = Date.now(),
): Promise<void> {
  const existing = sanitizeDeferred(await kvGet<unknown>(DEFERRED_KEY).catch(() => []));
  const key = eventKey(event);
  const filtered = existing.filter((entry) => eventKey(entry.event) !== key);
  filtered.push({ event, deferredAt: now });
  const trimmed =
    filtered.length > MAX_DEFERRED_EVENTS
      ? filtered.slice(filtered.length - MAX_DEFERRED_EVENTS)
      : filtered;
  await kvSet(DEFERRED_KEY, trimmed);
  await bumpGate().catch(() => undefined);
  console.warn('[collector] cyclic invocation limit reached; deferring to hourly tick', {
    step: event.step,
    ...(Number.isInteger(event.snapshotSeq) ? { snapshotSeq: event.snapshotSeq } : {}),
    ...(event.batch !== undefined ? { batch: event.batch } : {}),
    ...(typeof event.runId === 'string' ? { runId: event.runId } : {}),
    ...(event.cursor !== undefined ? { cursor: event.cursor } : {}),
    ...(Number.isInteger(event.seq) ? { seq: event.seq } : {}),
    context: contextLabel,
  });
}

/**
 * Pushes an event to `accessradar-collect`. If Forge throws `InvocationLimitReachedError`,
 * defers the event to the next hourly tick instead of throwing or triggering retries.
 */
export async function pushOrDefer(
  event: CollectEvent,
  opts?: { delayInSeconds?: number; context?: string },
): Promise<'pushed' | 'deferred'> {
  try {
    await push(event, opts?.delayInSeconds);
    return 'pushed';
  } catch (e) {
    if (isInvocationLimitReachedError(e)) {
      await deferCollectEvent(event, opts?.context ?? event.step);
      return 'deferred';
    }
    throw e;
  }
}

/**
 * Called by `ar-tick` (a fresh root invocation) before `failStale()` to re-enqueue
 * events deferred due to cyclic invocation limits. Drops events whose snapshot or
 * campaign run has already reached a terminal state, and touches active snapshots so
 * `failStale()` does not mark them failed on the same tick.
 */
export async function resumeDeferredEvents(
  maxPushes = DEFAULT_MAX_RESUME_PER_TICK,
): Promise<{ resumed: number; remaining: number }> {
  const entries = sanitizeDeferred(await kvGet<unknown>(DEFERRED_KEY).catch(() => []));
  if (!entries.length) return { resumed: 0, remaining: 0 };

  let resumed = 0;
  const remaining: DeferredCollectEntry[] = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const ev = entry.event;

    if (resumed >= maxPushes) {
      remaining.push(...entries.slice(i));
      break;
    }

    if (Number.isInteger(ev.snapshotSeq) && Number(ev.snapshotSeq) > 0) {
      const snap = await getSnapshot(Number(ev.snapshotSeq), false);
      if (
        !snap ||
        snap.status === 'complete' ||
        snap.status === 'partial' ||
        snap.status === 'failed'
      ) {
        continue;
      }
      // Touch updated_at so failStale() in the same tick does not fail a deferred snapshot.
      await updateSnapshot(Number(ev.snapshotSeq), {});
    }

    if (typeof ev.runId === 'string' && ev.runId) {
      const run = await getCampaignRun(ev.runId);
      if (!run || run.status === 'completed' || run.status === 'failed') {
        continue;
      }
    }

    try {
      await push(ev);
      resumed += 1;
    } catch (e) {
      if (isInvocationLimitReachedError(e)) {
        remaining.push(...entries.slice(i));
        console.warn('[tick] cyclic invocation limit while resuming deferred events', {
          resumed,
          remaining: remaining.length,
        });
        break;
      }
      remaining.push(entry);
    }
  }

  await kvSet(DEFERRED_KEY, remaining);
  if (resumed) {
    console.log('[tick] resumed deferred collector events', {
      resumed,
      remaining: remaining.length,
    });
  }
  return { resumed, remaining: remaining.length };
}
