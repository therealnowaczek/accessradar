import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Manifest = {
  app: { rovo?: { tag: string; description: string; keywords: string[] } };
  modules: Record<string, Array<{ key: string; title?: unknown }>>;
  translations: { resources: Array<{ key: string; path: string }>; fallback: { default: string } };
};
const manifest = parse(readFileSync('manifest.yml', 'utf8')) as Manifest;
const LOCALES = [
  'en-US',
  'de-DE',
  'es-ES',
  'fr-FR',
  'it-IT',
  'ja-JP',
  'ko-KR',
  'nl-NL',
  'pl-PL',
  'pt-BR',
  'zh-CN',
  'zh-TW',
];

const i18nKeys = (): string[] => {
  const keys: string[] = [];
  const walk = (v: unknown) => {
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.i18n === 'string') keys.push(o.i18n);
      Object.values(o).forEach(walk);
    }
  };
  walk(manifest.modules);
  return keys;
};
const lookup = (obj: Record<string, unknown>, key: string): unknown =>
  key in obj
    ? obj[key]
    : key
        .split('.')
        .reduce<unknown>((a, p) => (a as Record<string, unknown> | undefined)?.[p], obj);

describe('manifest app.rovo metadata', () => {
  it('meets the Forge limits (tag 8, description 100, keywords 50 combined)', () => {
    const r = manifest.app.rovo!;
    expect(r.tag.length).toBeGreaterThan(0);
    expect(r.tag.length).toBeLessThanOrEqual(8);
    expect(r.description.length).toBeLessThanOrEqual(100);
    expect(r.keywords.join('').length).toBeLessThanOrEqual(50);
  });
});

describe('manifest translations', () => {
  it('lists all 12 locales with existing files and en-US as default', () => {
    expect(manifest.translations.resources.map((r) => r.key).sort()).toEqual([...LOCALES].sort());
    expect(manifest.translations.fallback.default).toBe('en-US');
    for (const r of manifest.translations.resources) expect(existsSync(r.path), r.path).toBe(true);
  });

  it('every manifest i18n key resolves to non-empty text in every locale', () => {
    const keys = i18nKeys();
    expect(keys.length).toBeGreaterThan(0);
    for (const r of manifest.translations.resources) {
      const file = JSON.parse(readFileSync(r.path, 'utf8')) as Record<string, unknown>;
      for (const k of keys) {
        const v = lookup(file, k);
        expect(typeof v === 'string' && v.trim().length > 0, `${r.key}: ${k}`).toBe(true);
      }
    }
  });
});
