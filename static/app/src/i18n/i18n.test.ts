import { describe, expect, it } from 'vitest';
import { en } from './en';
import { loadLocale, setCatalog, t, UI_LOCALES, resolveUiLocale, type MessageKey } from './index';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)(?=\s*[,}])/g)].map((m) => m[1]).sort();

describe('resolveUiLocale', () => {
  it.each([
    ['en_US', 'en-US'],
    ['en_GB', 'en-US'],
    ['pt_BR', 'pt-BR'],
    ['pt_PT', 'pt-BR'],
    ['de_DE', 'de-DE'],
    ['zh', 'zh-CN'],
    ['zh_CN', 'zh-CN'],
    ['zh_SG', 'zh-CN'],
    ['zh_MY', 'zh-CN'],
    ['zh-Hans', 'zh-CN'],
    ['zh_TW', 'zh-TW'],
    ['zh_Hans_HK', 'zh-CN'],
    ['zh-Hant-CN', 'zh-TW'],
    ['zh_HK', 'zh-TW'],
    ['zh_MO', 'zh-TW'],
    ['zh-Hant', 'zh-TW'],
    ['ru_RU', 'en-US'],
    ['', 'en-US'],
    [undefined, 'en-US'],
  ])('%s -> %s', (raw, want) => {
    expect(resolveUiLocale(raw)).toBe(want);
  });
});

describe('catalogs', () => {
  it.each(UI_LOCALES)(
    '%s describes snapshot alerts without promising immediate delivery',
    async (locale) => {
      const catalog = locale === 'en-US' ? en : (await import(`./locales/${locale}.json`)).default;
      const message = catalog['planGate.snapshotAlerts'];
      expect(message).toMatch(
        /snapshot|migawk|instant[aáâ]n|momentopnam|スナップショット|스냅샷|快照/i,
      );
      expect(message).not.toMatch(
        /real[- ]?time|czasie rzeczywistym|echtzeit|temps réel|tiempo real|tempo real|tempo reale|リアルタイム|실시간|实时|即時/i,
      );
    },
  );

  it('has exactly the twelve UI locales', () => {
    expect(UI_LOCALES).toHaveLength(12);
  });

  for (const locale of UI_LOCALES.filter((l) => l !== 'en-US')) {
    it(`${locale}: known keys, same placeholders, no em dash`, async () => {
      const mod = (await import(`./locales/${locale}.json`)) as { default: Record<string, string> };
      for (const [key, value] of Object.entries(mod.default)) {
        expect(key in en, `${locale}: unknown key ${key}`).toBe(true);
        expect(placeholders(value), `${locale}: placeholders of ${key}`).toEqual(
          placeholders(en[key as MessageKey]),
        );
        expect(value, `${locale}: em dash in ${key}`).not.toContain('—');
      }
    });
  }
});

describe('t', () => {
  it('falls back per key to English, never to the key', () => {
    setCatalog({}, 'pl-PL');
    expect(t('settings.save')).toBe(en['settings.save']);
    setCatalog(en);
  });

  it('resolves ICU plurals with the locale rules', () => {
    const catalog = {
      'exceptions.registered':
        '{count, plural, one {# wyjątek} few {# wyjątki} many {# wyjątków} other {# wyjątku}}',
    };
    setCatalog(catalog, 'pl-PL');
    expect(t('exceptions.registered', { count: 1 })).toBe('1 wyjątek');
    expect(t('exceptions.registered', { count: 3 })).toBe('3 wyjątki');
    expect(t('exceptions.registered', { count: 5 })).toBe('5 wyjątków');
    setCatalog(en);
  });

  it('pluralises the seat summary in English', () => {
    setCatalog(en);
    expect(t('seats.productSummary', { seats: 1, groups: 1 })).toBe(
      '1 seat holder through 1 group',
    );
    expect(t('seats.productSummary', { seats: 5, groups: 2 })).toBe(
      '5 seat holders through 2 groups',
    );
  });

  it('loadLocale keeps English for an unknown locale', async () => {
    expect(await loadLocale('ru_RU')).toBe('en-US');
    expect(t('settings.save')).toBe(en['settings.save']);
  });
});

describe('localized counts', () => {
  it.each(UI_LOCALES)('uses the active locale for counts and plurals in %s', async (locale) => {
    try {
      expect(await loadLocale(locale)).toBe(locale);
      const number = new Intl.NumberFormat(locale);
      for (const count of [1, 3, 5, 12012, 12022]) {
        const digits = number.format(count);
        expect(t('changes.tabCount', { label: '12345', count })).toContain(digits);
        expect(t('changes.tabCount', { label: '12345', count })).toContain('12345');
        expect(t('groups.membersJoined', { count })).toContain(digits);
        expect(t('groups.membersLeft', { count })).toContain(digits);
      }
      for (const count of [0, 1, 2, 5, 12, 22, 12022]) {
        expect(t('projects.unreadGroups', { count })).toContain(
          t('projects.groupsWithUnknownMembers'),
        );
        for (const key of [
          'projects.unreadGroups',
          'reviews.aiDone',
          'policies.kpiActiveHint',
        ] as const) {
          expect(t(key, { count })).toContain(number.format(count));
        }
        const summary = t('groups.trackedSummary', { changed: count, tracked: 12345 });
        expect(summary).toContain(number.format(count));
        expect(summary).toContain(number.format(12345));
      }
      const selected = t('queue.selected', { selected: 12012, total: 12022 });
      expect(selected).toContain(number.format(12012));
      expect(selected).toContain(number.format(12022));
      expect(t('queue.pendingCount', { selected: '0012345' })).toContain('0012345');
      const progress = t('reviewsView.decidedOf', { decided: 12012, total: 12022 });
      expect(progress).toContain(number.format(12012));
      expect(progress).toContain(number.format(12022));
    } finally {
      setCatalog(en);
    }
  });
});

it('keeps the Jira catalog when a pending browser locale becomes stale', async () => {
  let current = true;
  const startup = loadLocale('pl-PL', () => current);
  current = false;
  await loadLocale('en_US');
  await startup;
  expect(t('skeletons.loading')).toBe(en['skeletons.loading']);
});

it('uses Polish case forms for incomplete areas and group membership changes', async () => {
  try {
    await loadLocale('pl-PL');
    for (const count of [1, 2, 5, 12, 22]) {
      const area = count === 1 ? 'obszaru' : 'obszarów';
      expect(t('shared.areasCouldNotBeRead', { count })).toContain(`z ${count} ${area}`);
      const members = count === 1 ? 'osoba' : [2, 22].includes(count) ? 'osoby' : 'osób';
      for (const key of ['groups.membersJoined', 'groups.membersLeft'] as const) {
        expect(t(key, { count })).toContain(`${count} ${members}`);
      }
    }
  } finally {
    setCatalog(en);
  }
});
