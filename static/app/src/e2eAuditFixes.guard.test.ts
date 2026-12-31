import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { datePlaceholder } from './format';

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('E2E audit fixes (2026-12-27)', () => {
  it('Changes filters select the "All" option for the default empty value', () => {
    const code = src('./views/ChangesView.tsx');
    expect(code).not.toContain('value ? opts.find((o) => o.value === value) : null');
    expect(code).toContain('value={opts.find((o) => o.value === value) ?? ALL}');
  });

  it('DateField passes an explicit placeholder to the Atlaskit DatePicker', () => {
    const code = src('./ui.tsx');
    const picker = code.slice(
      code.indexOf('<DatePicker'),
      code.indexOf('/>', code.indexOf('<DatePicker')),
    );
    expect(picker).toContain('placeholder={datePlaceholder(locale)}');
  });

  it('date placeholders follow the locale order and never show the Atlaskit sample date', () => {
    expect(datePlaceholder('en-US')).toBe('MM/DD/YYYY');
    expect(datePlaceholder('en-GB')).toBe('DD/MM/YYYY');
    expect(datePlaceholder('pl-PL')).toBe('DD.MM.RRRR');
    expect(datePlaceholder('de-DE')).toBe('TT.MM.JJJJ');
    expect(datePlaceholder('fr-FR')).toBe('JJ/MM/AAAA');
    expect(datePlaceholder('pt-BR')).toBe('DD/MM/AAAA');
    expect(datePlaceholder('ja-JP')).toBe('YYYY/MM/DD');
    for (const locale of ['en-US', 'de-DE', 'fr-FR', 'ko-KR', 'zh-TW', 'pt-BR']) {
      expect(datePlaceholder(locale)).not.toMatch(/1993/);
    }
  });

  it('snapshot contents and progress use localized stat labels', () => {
    expect(src('./views/SnapshotsView.tsx')).toContain('snapshotStatLabel(k)');
    expect(src('./shared.tsx')).toContain('snapshotStatLabel(k)');
  });

  it('project reminder banners use copy for the page they are shown on', () => {
    const code = src('./views/ProjectReviewView.tsx');
    expect(code).toContain("t('projectReview.reminderHere')");
  });

  it('Standard edition hides the evidence pack button and menu item', () => {
    const code = src('./views/ReviewsView.tsx');
    expect(code).toContain('features?.evidencePack === false');
    expect(code).toContain('{signed && !evidenceLocked ? (');
    expect(code).toContain("d?.review.status === 'signed' && !evidenceLocked");
  });
});
