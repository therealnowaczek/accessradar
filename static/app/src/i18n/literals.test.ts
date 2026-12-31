import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../api';
import { matrixCsv, matrixMarkdown } from '../export/evidence';
import { permissionLabel, permissionLabelEn } from '../format';
import { en } from './en';
import { setCatalog, t, UI_LOCALES, type MessageKey } from './index';
import { matchTemplate, templateParts, translatedError, trPath, trServer } from './server';

const SRC = join(__dirname, '..');
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)(?=\s*[,}])/g)].map((m) => m[1]).sort();
const load = async (locale: string) =>
  ((await import(`./locales/${locale}.json`)) as { default: Record<string, string> }).default;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'locales' && name !== 'node_modules') sourceFiles(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== 'en.ts') {
      out.push(p);
    }
  }
  return out;
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

describe('t() literals', () => {
  it('every t("literal") key exists in the English catalog', () => {
    const missing: string[] = [];
    let seen = 0;
    for (const file of sourceFiles(SRC)) {
      const sf = parse(file);
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 't') {
          const a = n.arguments[0];
          if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) {
            seen += 1;
            if (!(a.text in en)) missing.push(`${relative(SRC, file)}: ${a.text}`);
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(seen).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });
});

describe('catalog parity', () => {
  const locales = UI_LOCALES.filter((l) => l !== 'en-US');
  for (const locale of locales) {
    it(`${locale}: same keys as English, non-empty, same placeholders`, async () => {
      const cat = await load(locale);
      const enKeys = Object.keys(en).sort();
      expect(Object.keys(cat).sort()).toEqual(enKeys);
      for (const key of enKeys) {
        const value = cat[key]!;
        expect(value.trim().length, `${locale}: empty ${key}`).toBeGreaterThan(0);
        expect(placeholders(value), `${locale}: placeholders of ${key}`).toEqual(
          placeholders(en[key as MessageKey]),
        );
      }
    });
  }
});

/** Attributes whose string literal is shown to the user. Existing exceptions are listed explicitly. */
const COPY_ATTRS = new Set([
  'label',
  'title',
  'placeholder',
  'aria-label',
  'description',
  'header',
]);
const ALLOWED_LITERALS = new Set<string>(['AccessRadar']);

describe('hardcoded copy guard', () => {
  it('has no new English literal in user-facing JSX attributes', () => {
    const found: string[] = [];
    for (const file of sourceFiles(SRC).filter((f) => f.endsWith('.tsx'))) {
      const sf = parse(file);
      const visit = (n: ts.Node) => {
        if (
          ts.isJsxAttribute(n) &&
          COPY_ATTRS.has(n.name.getText()) &&
          n.initializer &&
          ts.isStringLiteral(n.initializer)
        ) {
          const v = n.initializer.text;
          if (/[A-Za-z]{3,}/.test(v) && !ALLOWED_LITERALS.has(v))
            found.push(`${relative(SRC, file)}: ${v}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(found).toEqual([]);
  });
});

describe('server text translation (fr-FR)', () => {
  afterEach(() => setCatalog(en));

  const useFrench = async () => setCatalog((await load('fr-FR')) as never, 'fr-FR');

  it.each(UI_LOCALES)('hides resolver diagnostics in %s', async (locale) => {
    if (locale !== 'en-US') setCatalog((await load(locale)) as never, locale);
    const failure = 'Something went wrong: Failed to execute migration with name v023_rate_usage';
    expect(translatedError(failure)).toBe(t('api.somethingWentWrong'));
    expect(trServer(failure)).toBe(t('api.somethingWentWrong'));
    expect(translatedError('Invalid snapshot')).toBe(t('server.invalidSnapshot'));
  });

  it('translates exact texts and falls back to the original for unknown text', async () => {
    await useFrench();
    expect(trServer('Invalid snapshot')).toBe(t('server.invalidSnapshot' as MessageKey));
    expect(trServer('Invalid snapshot')).not.toBe('Invalid snapshot');
    expect(trServer('Acme Corp admins')).toBe('Acme Corp admins');
    expect(trServer('')).toBe('');
    expect(trServer(null)).toBe('');
  });

  it('fills {0} templates and translates captured permission names', async () => {
    await useFrench();
    const out = trServer('Anyone access on Browse projects');
    expect(out).not.toBe('Anyone access on Browse projects');
    expect(out).toContain(permissionLabel('BROWSE_PROJECTS'));
    expect(trServer('Space list failed (503)')).toContain('503');
    expect(trServer('Space list failed (503)')).not.toContain('Space list');
  });

  it('keeps user-supplied names inside a template untouched', async () => {
    await useFrench();
    const out = trServer('Closed account Zażółć Gęślą');
    expect(out).toContain('Zażółć Gęślą');
    expect(out).not.toContain('Closed account');
  });

  it('translates a why-path hop by hop', async () => {
    await useFrench();
    const out = trPath('group “devs” → role “Developers” → scheme “Default”');
    expect(out.split(' → ')).toHaveLength(3);
    expect(out).toContain('devs');
    expect(out).not.toContain('group “devs”');
  });

  it('does not let a single-hop template swallow a multi-hop path', async () => {
    await useFrench();
    const out = trPath(
      'role “atlassian-addons” → scheme “ARTEST: Simplified” → any Jira application access',
    );
    expect(out.split(' → ')).toHaveLength(3);
    expect(out).not.toContain('scheme “');
    expect(out).not.toContain('role “');
    expect(out).not.toContain('any Jira application access');
  });

  it('matchTemplate edge cases', () => {
    const parts = templateParts('Found {0} spaces and {1} scheme grants')!;
    expect(matchTemplate(parts, 'Found 3 spaces and 4 scheme grants')).toEqual(['3', '4']);
    expect(matchTemplate(parts, 'Found 3 spaces')).toBeNull();
    expect(matchTemplate(parts, 'Prefix Found 3 spaces and 4 scheme grants')).toBeNull();
    expect(templateParts('no placeholders here')).toBeNull();
  });
});

describe('round trip: exports and forms stay raw English under a non-English UI', () => {
  afterEach(() => setCatalog(en));

  const snap = {
    seq: 7,
    status: 'complete',
    trigger: 'manual',
    collectorMode: 'app',
    engineVersion: '1.0.0',
    startedAt: Date.UTC(2026, 9, 9, 10, 0, 0),
    finishedAt: Date.UTC(2026, 9, 9, 10, 2, 0),
    updatedAt: 0,
    progress: null,
    stats: null,
    points: 10,
    calls: 5,
    contentHash: 'c'.repeat(64),
    error: null,
    gaps: 0,
  } as unknown as Snapshot;
  const ctx = {
    tz: 'Europe/Warsaw',
    now: Date.UTC(2026, 9, 9, 12, 0, 0),
    siteUrl: 'https://x.atlassian.net',
  };
  const rows = [
    {
      project_key: 'OPS',
      display_name: 'Ann',
      permission: 'BROWSE_PROJECTS',
      path: 'role “Users”',
    },
  ];

  it('matrix CSV and Markdown keep English labels and raw reasons while the UI label is French', async () => {
    setCatalog((await load('fr-FR')) as never, 'fr-FR');
    expect(permissionLabel('BROWSE_PROJECTS')).not.toBe('Browse projects');
    expect(permissionLabelEn('BROWSE_PROJECTS')).toBe('Browse projects');
    const csv = matrixCsv(snap, rows as never, ctx as never);
    expect(csv).toContain('BROWSE_PROJECTS');
    expect(csv).toContain('role “Users”');
    expect(csv).not.toContain(permissionLabel('BROWSE_PROJECTS'));
    const md = matrixMarkdown(snap, rows as never, ctx as never);
    expect(md).not.toContain(permissionLabel('BROWSE_PROJECTS'));
    expect(md).toMatch(/Browse projects|BROWSE_PROJECTS/);
  });

  it('the raw server text is what a form or export holds; only trServer renders French', async () => {
    setCatalog((await load('fr-FR')) as never, 'fr-FR');
    const raw = 'Invalid snapshot';
    const rawCopy = `${raw}`;
    expect(rawCopy).toBe('Invalid snapshot');
    expect(trServer(raw)).not.toBe(raw);
    expect(trServer(trServer(raw))).toBe(trServer(raw));
  });
});
