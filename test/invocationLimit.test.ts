import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const kv = new Map<string, unknown>();
  return {
    kv,
    push: vi.fn(),
    bumpGate: vi.fn(),
    getSnapshot: vi.fn(),
    updateSnapshot: vi.fn(),
    getCampaignRun: vi.fn(),
  };
});

vi.mock('../src/lib/queue', () => ({
  push: mocks.push,
}));
vi.mock('../src/db/settings', () => ({
  kvGet: async <T>(key: string) => (mocks.kv.has(key) ? (mocks.kv.get(key) as T) : null),
  kvSet: async (key: string, val: unknown) => {
    mocks.kv.set(key, val);
  },
}));
vi.mock('../src/collector/gate', () => ({
  bumpGate: mocks.bumpGate,
}));
vi.mock('../src/db/snapshots', () => ({
  getSnapshot: mocks.getSnapshot,
  updateSnapshot: mocks.updateSnapshot,
}));
vi.mock('../src/db/campaigns', () => ({
  getCampaignRun: mocks.getCampaignRun,
}));

import { isInvocationLimitReachedError } from '../src/lib/errors';
import {
  DEFERRED_KEY,
  deferCollectEvent,
  pushOrDefer,
  resumeDeferredEvents,
  type DeferredCollectEntry,
} from '../src/collector/deferred';

function makeCyclicLimitError(): Error {
  const err = new Error('The limit on cyclic invocation has been reached');
  err.name = 'InvocationLimitReachedError';
  return err;
}

describe('isInvocationLimitReachedError', () => {
  it('detects by name, code, message, and nested cause', () => {
    expect(isInvocationLimitReachedError(makeCyclicLimitError())).toBe(true);
    expect(isInvocationLimitReachedError({ code: 'CYCLIC_INVOCATION_LIMIT' })).toBe(true);
    expect(
      isInvocationLimitReachedError(
        new Error('Queue push failed: The limit on cyclic invocation has been reached'),
      ),
    ).toBe(true);
    expect(
      isInvocationLimitReachedError(new Error('outer wrapper', { cause: makeCyclicLimitError() })),
    ).toBe(true);
  });

  it('returns false for unrelated errors and safely handles circular causes', () => {
    expect(isInvocationLimitReachedError(new Error('SQL timeout'))).toBe(false);
    expect(isInvocationLimitReachedError(null)).toBe(false);
    expect(isInvocationLimitReachedError(undefined)).toBe(false);

    const cyclic: Record<string, unknown> = { message: 'other error' };
    cyclic.cause = cyclic;
    expect(isInvocationLimitReachedError(cyclic)).toBe(false);
  });
});

describe('pushOrDefer and resumeDeferredEvents', () => {
  beforeEach(() => {
    mocks.kv.clear();
    mocks.push.mockReset().mockResolvedValue(undefined);
    mocks.bumpGate.mockReset().mockResolvedValue(undefined);
    mocks.getSnapshot.mockReset();
    mocks.updateSnapshot.mockReset().mockResolvedValue(undefined);
    mocks.getCampaignRun.mockReset();
  });

  it('returns pushed when queue push succeeds', async () => {
    const res = await pushOrDefer({ step: 'GROUPS', snapshotSeq: 5, batch: 2 });
    expect(res).toBe('pushed');
    expect(mocks.push).toHaveBeenCalledWith(
      { step: 'GROUPS', snapshotSeq: 5, batch: 2 },
      undefined,
    );
    expect(mocks.kv.has(DEFERRED_KEY)).toBe(false);
    expect(mocks.bumpGate).not.toHaveBeenCalled();
  });

  it('defers cleanly without throwing when push hits InvocationLimitReachedError', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.push.mockRejectedValueOnce(makeCyclicLimitError());

    const res = await pushOrDefer(
      { step: 'CAMPAIGN_MATERIALIZE', runId: 'run-1', cursor: 25 },
      { context: 'campaign_materialize_next' },
    );

    expect(res).toBe('deferred');
    expect(mocks.bumpGate).toHaveBeenCalledTimes(1);
    const saved = mocks.kv.get(DEFERRED_KEY) as DeferredCollectEntry[];
    expect(saved).toHaveLength(1);
    expect(saved[0].event).toEqual({
      step: 'CAMPAIGN_MATERIALIZE',
      runId: 'run-1',
      cursor: 25,
    });
    expect(warn).toHaveBeenCalledWith(
      '[collector] cyclic invocation limit reached; deferring to hourly tick',
      expect.objectContaining({
        step: 'CAMPAIGN_MATERIALIZE',
        runId: 'run-1',
        cursor: 25,
        context: 'campaign_materialize_next',
      }),
    );
    warn.mockRestore();
  });

  it('rethrows non-cyclic-limit errors', async () => {
    mocks.push.mockRejectedValueOnce(new Error('network blip'));
    await expect(pushOrDefer({ step: 'PLAN', snapshotSeq: 1, batch: 0 })).rejects.toThrow(
      'network blip',
    );
  });

  it('resumes active deferred snapshot and campaign steps, touches snapshot updated_at, and drops terminal ones', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await deferCollectEvent({ step: 'PROJECTS', snapshotSeq: 10, batch: 1 });
    await deferCollectEvent({ step: 'GROUPS', snapshotSeq: 11, batch: 0 });
    await deferCollectEvent({ step: 'CAMPAIGN_MATERIALIZE', runId: 'run-active', cursor: 50 });
    await deferCollectEvent({ step: 'CAMPAIGN_RUN', runId: 'run-done', waits: 2 });

    mocks.getSnapshot.mockImplementation(async (seq: number) =>
      seq === 10 ? { seq: 10, status: 'running' } : { seq: 11, status: 'complete' },
    );
    mocks.getCampaignRun.mockImplementation(async (runId: string) =>
      runId === 'run-active'
        ? { id: runId, status: 'materializing' }
        : { id: runId, status: 'completed' },
    );

    const out = await resumeDeferredEvents();
    expect(out).toEqual({ resumed: 2, remaining: 0 });
    expect(mocks.updateSnapshot).toHaveBeenCalledWith(10, {});
    expect(mocks.push).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledWith({ step: 'PROJECTS', snapshotSeq: 10, batch: 1 });
    expect(mocks.push).toHaveBeenCalledWith({
      step: 'CAMPAIGN_MATERIALIZE',
      runId: 'run-active',
      cursor: 50,
    });
    expect(mocks.kv.get(DEFERRED_KEY)).toEqual([]);
    log.mockRestore();
    warn.mockRestore();
  });

  it('respects maxPushes cap and keeps remaining deferred events for the next tick', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await deferCollectEvent({ step: 'REMINDERS' });
    await deferCollectEvent({ step: 'ALERTS', seq: 3 });
    await deferCollectEvent({ step: 'REMEDIATION', seq: 3 });

    const out = await resumeDeferredEvents(2);
    expect(out).toEqual({ resumed: 2, remaining: 1 });
    expect(mocks.push).toHaveBeenCalledTimes(2);
    const left = mocks.kv.get(DEFERRED_KEY) as DeferredCollectEntry[];
    expect(left).toHaveLength(1);
    expect(left[0].event).toEqual({ step: 'REMEDIATION', seq: 3 });
    log.mockRestore();
    warn.mockRestore();
  });
});
