import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockAppContext = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock('@forge/api', () => ({
  getAppContext: () => mockAppContext.value,
}));

import {
  ensureConsoleWrapped,
  extractInstallationShortId,
  getCurrentLogTag,
  parseInstallationShortId,
  withLogContext,
} from '../src/lib/logContext';

const UUID_A = '12345678-aaaa-4bbb-8ccc-111111111111';
const UUID_B = 'abcdef01-2222-4333-8444-222222222222';
const ARI_A = `ari:cloud:ecosystem::installation/${UUID_A}`;
const ARI_B = `ari:cloud:ecosystem::installation/${UUID_B}`;

describe('logContext', () => {
  const origConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };

  beforeEach(() => {
    mockAppContext.value = {};
  });

  afterEach(() => {
    console.log = origConsole.log;
    console.info = origConsole.info;
    console.warn = origConsole.warn;
    console.error = origConsole.error;
    console.debug = origConsole.debug;
  });

  it('parses valid installation ARIs and UUIDs and rejects non-installation strings', () => {
    expect(parseInstallationShortId(ARI_A)).toBe('12345678');
    expect(parseInstallationShortId(UUID_B.toUpperCase())).toBe('abcdef01');
    expect(parseInstallationShortId(`  ${ARI_A}  `)).toBe('12345678');
    expect(
      parseInstallationShortId('ari:cloud:jira::site/12345678-aaaa-4bbb-8ccc-111111111111'),
    ).toBeNull();
    expect(parseInstallationShortId('557058:12345678-aaaa-4bbb-8ccc-111111111111')).toBeNull();
    expect(parseInstallationShortId('user@example.com')).toBeNull();
    expect(parseInstallationShortId('not-a-uuid')).toBeNull();
    expect(parseInstallationShortId('')).toBeNull();
    expect(parseInstallationShortId(null)).toBeNull();
    expect(parseInstallationShortId(12345)).toBeNull();
  });

  it('extracts installation shortId from context fields with getAppContext fallback', () => {
    expect(extractInstallationShortId({ installContext: ARI_A })).toBe('12345678');
    expect(extractInstallationShortId({ installationAri: ARI_B })).toBe('abcdef01');
    expect(extractInstallationShortId({ appContext: { installContext: UUID_A } })).toBe('12345678');

    mockAppContext.value = { installContext: ARI_B };
    expect(extractInstallationShortId({})).toBe('abcdef01');
    expect(extractInstallationShortId({ installContext: 'invalid-value' })).toBe('abcdef01');
  });

  it('propagates [inst:<shortId>] across async calls for all console methods', async () => {
    const calls: Record<string, unknown[][]> = {
      log: [],
      info: [],
      warn: [],
      error: [],
      debug: [],
    };
    console.log = (...args: unknown[]) => calls.log.push(args);
    console.info = (...args: unknown[]) => calls.info.push(args);
    console.warn = (...args: unknown[]) => calls.warn.push(args);
    console.error = (...args: unknown[]) => calls.error.push(args);
    console.debug = (...args: unknown[]) => calls.debug.push(args);

    await withLogContext({ installContext: ARI_A }, async () => {
      expect(getCurrentLogTag()).toBe('[inst:12345678]');
      await Promise.resolve();
      console.log('hello', { count: 1 });
      console.info('info msg');
      console.warn('warn msg');
      console.error(new Error('boom'));
      console.debug({ nested: true });
    });

    expect(getCurrentLogTag()).toBeUndefined();
    expect(calls.log).toEqual([['[inst:12345678] hello', { count: 1 }]]);
    expect(calls.info).toEqual([['[inst:12345678] info msg']]);
    expect(calls.warn).toEqual([['[inst:12345678] warn msg']]);
    expect(calls.error[0][0]).toBe('[inst:12345678]');
    expect(calls.error[0][1]).toBeInstanceOf(Error);
    expect(calls.debug).toEqual([['[inst:12345678]', { nested: true }]]);
  });

  it('re-wraps console methods when the runtime replaces them after module load', async () => {
    const firstSink: unknown[][] = [];
    console.log = (...args: unknown[]) => firstSink.push(args);
    await withLogContext({ installContext: ARI_A }, async () => {
      console.log('first');
    });
    expect(firstSink).toEqual([['[inst:12345678] first']]);

    // Simulate Forge runtime swapping console.log with a fresh unwrapped function.
    const secondSink: unknown[][] = [];
    console.log = (...args: unknown[]) => secondSink.push(args);

    await withLogContext({ installContext: ARI_B }, async () => {
      console.log('second');
    });
    expect(secondSink).toEqual([['[inst:abcdef01] second']]);
  });

  it('is idempotent and never double-prefixes messages already starting with [inst:', async () => {
    const sink: unknown[][] = [];
    console.log = (...args: unknown[]) => sink.push(args);

    ensureConsoleWrapped();
    ensureConsoleWrapped();
    ensureConsoleWrapped();

    await withLogContext({ installContext: ARI_A }, async () => {
      console.log('[inst:12345678] already tagged');
      console.log('normal');
    });

    expect(sink).toEqual([['[inst:12345678] already tagged'], ['[inst:12345678] normal']]);
  });

  it('handles missing or invalid installation IDs gracefully without leaking outer context', async () => {
    const sink: unknown[][] = [];
    console.log = (...args: unknown[]) => sink.push(args);

    await withLogContext({ installContext: ARI_A }, async () => {
      console.log('outer');
      await withLogContext({ installContext: 'not-valid' }, async () => {
        expect(getCurrentLogTag()).toBeUndefined();
        console.log('inner-untagged');
      });
      console.log('outer-again');
    });

    expect(sink).toEqual([
      ['[inst:12345678] outer'],
      ['inner-untagged'],
      ['[inst:12345678] outer-again'],
    ]);
  });

  it('isolates concurrent invocations with different installation IDs', async () => {
    const sink: unknown[][] = [];
    console.log = (...args: unknown[]) => sink.push(args);

    const p1 = withLogContext({ installContext: ARI_A }, async () => {
      console.log('a-1');
      await new Promise((r) => setTimeout(r, 15));
      console.log('a-2');
    });
    const p2 = withLogContext({ installContext: ARI_B }, async () => {
      console.log('b-1');
      await new Promise((r) => setTimeout(r, 5));
      console.log('b-2');
    });

    await Promise.all([p1, p2]);
    expect(sink).toContainEqual(['[inst:12345678] a-1']);
    expect(sink).toContainEqual(['[inst:12345678] a-2']);
    expect(sink).toContainEqual(['[inst:abcdef01] b-1']);
    expect(sink).toContainEqual(['[inst:abcdef01] b-2']);
  });
});
