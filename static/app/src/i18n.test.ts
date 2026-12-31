import { afterEach, describe, expect, it } from 'vitest';
import { loadLocale, setCatalog, t } from './i18n';

describe('t()', () => {
  afterEach(() => setCatalog({}));

  it('returns the English text and fills placeholders', () => {
    expect(t('planGate.badge')).toBe('Advanced');
    expect(t('planGate.sample.closedOf', { closed: 2, total: 5 })).toBe('2 of 5 closed');
  });

  it('falls back to English, never the key, when the active catalog misses a key', () => {
    setCatalog({ 'planGate.badge': 'Zaawansowany' });
    expect(t('planGate.badge')).toBe('Zaawansowany');
    expect(t('planGate.sample')).toBe('Sample data');
  });
});

describe('Polish Jira terminology', () => {
  afterEach(() => setCatalog({}));
  it('uses the same noun in navigation, filters and campaign previews', async () => {
    await loadLocale('pl-PL');
    expect(t('nav.explore-projects.label')).toBe('Przestrzenie');
    expect(t('projects.searchSpaces')).toContain('przestrzeni');
    for (const [count, noun] of [
      [1, 'przestrzeń'],
      [2, 'przestrzenie'],
      [5, 'przestrzeni'],
      [12, 'przestrzeni'],
      [22, 'przestrzenie'],
    ] as const) {
      expect(t('campaigns.previewDescription', { count })).toContain(`${count} ${noun}.`);
    }
  });
  it('does not imply a number of licences per group in the summary', async () => {
    await loadLocale('pl-PL');
    expect(t('seats.productSummary', { seats: 1, groups: 3 })).toBe('Licencje (1) · Grupy (3)');
  });
});
