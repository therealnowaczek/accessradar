import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@forge/bridge';
import { call, AccessDenied } from './api';
import { t } from './i18n';

vi.mock('@forge/bridge', () => ({ invoke: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

it.each([
  'getStatus',
  'getOverview',
  'getSample',
  'listSnapshots',
  'getSnapshot',
  'listProjects',
  'exploreProjects',
  'projectAccess',
  'exploreGroups',
  'groupDetail',
  'exploreSeats',
  'explorePeople',
  'personAccess',
  'globalPermissions',
  'getChanges',
  'accessMatrix',
  'listReviews',
  'getReview',
  'getVerifyJob',
  'listExceptions',
  'listAlerts',
  'getWeeklyDigest',
  'listCampaigns',
  'previewCampaign',
  'getCampaignRun',
  'listRemediation',
  'getEvidencePack',
  'getSettings',
  'getEdition',
  'getActivity',
  'getExposure',
  'getAuditChanges',
  'getPolicies',
  'getPolicyEvidence',
  'getMyAssignment',
])('expires a pending %s and allows a new read', async (key) => {
  vi.useFakeTimers();
  let resolve!: (value: unknown) => void;
  vi.mocked(invoke)
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    )
    .mockResolvedValueOnce({ ok: true, data: 'current' });
  const first = call(key).catch((error) => error);
  await vi.advanceTimersByTimeAsync(19_999);
  expect(vi.getTimerCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(await first).toEqual(new Error(t('api.somethingWentWrong')));
  expect(await first).not.toBeInstanceOf(AccessDenied);
  expect(invoke).toHaveBeenCalledOnce();
  await expect(call(key)).resolves.toBe('current');
  resolve({ ok: false, forbidden: true });
  await vi.advanceTimersByTimeAsync(1);
  expect(vi.getTimerCount()).toBe(0);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it('preserves explicit denials and clears the timer', async () => {
  vi.useFakeTimers();
  vi.mocked(invoke).mockResolvedValueOnce({ ok: false, forbidden: true, error: 'denied' });
  await expect(call('getStatus')).rejects.toBeInstanceOf(AccessDenied);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['saveSettings', 'startSnapshot', 'decideItems', 'createReview'])(
  'awaits slow %s exactly once',
  async (key) => {
    vi.useFakeTimers();
    let resolve!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const result = call(key);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    resolve({ ok: true, data: 'confirmed' });
    await expect(result).resolves.toBe('confirmed');
    expect(invoke).toHaveBeenCalledOnce();
  },
);
