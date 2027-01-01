import { expect, it, vi } from 'vitest';
import { watchOnboardingReturn } from './onboardingReturn';

it('ignores focus during a click and refreshes once per page return', async () => {
  const host = new EventTarget();
  const page = Object.assign(new EventTarget(), { hidden: false });
  const reload = vi.fn(async () => true);
  const stop = watchOnboardingReturn(reload, page, host);
  const restored = () =>
    host.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  host.dispatchEvent(new Event('focus'));
  host.dispatchEvent(new Event('pageshow'));
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(reload).not.toHaveBeenCalled();
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  restored();
  expect(reload).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  restored();
  expect(reload).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  stop();
  restored();
  page.dispatchEvent(new Event('visibilitychange'));
  expect(reload).toHaveBeenCalledTimes(2);
});
