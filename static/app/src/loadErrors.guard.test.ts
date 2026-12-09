/**
 * Scale-audit guard (Radrly lessons, 9 Dec 2026): a failed load must never stay on skeletons, and
 * a user-started call must never fail silently.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = __dirname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'i18n' ? [] : files(p);
    return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
const src = files(ROOT).map((p) => ({ p: p.slice(ROOT.length + 1), s: readFileSync(p, 'utf8') }));

describe('load errors', () => {
  it('every file that renders skeletons also renders an ErrorState with Try again', () => {
    const bad = src
      .filter(({ s }) => s.includes('<SkeletonRoot') && !s.includes('<ErrorState'))
      .map(({ p }) => p);
    // Skeleton component definitions themselves are not screens.
    expect(bad.filter((p) => !/^skeleton/.test(p))).toEqual([]);
  });

  it('ErrorState offers a Try again action', () => {
    const ui = src.find(({ p }) => p === 'ui.tsx')!.s;
    expect(ui).toMatch(/SectionMessageAction onClick=\{retry\}>\{t\('ui\.tryAgain'\)/);
  });

  it('no call() result is swallowed with a bare .catch(() => undefined|null)', () => {
    const hits = src.flatMap(({ p, s }) =>
      s
        .split('\n')
        .flatMap((line, i) =>
          /\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(undefined|null|void 0)\s*\)/.test(line)
            ? [`${p}:${i + 1}`]
            : [],
        ),
    );
    expect(hits).toEqual([]);
  });

  it('every `void call(` has a .catch or .then within 6 lines (dev panel excluded)', () => {
    const bad = src
      .filter(({ p }) => p !== 'views/SpikePanel.tsx')
      .flatMap(({ p, s }) => {
        const lines = s.split('\n');
        return lines.flatMap((line, i) =>
          /void call[<(]/.test(line) &&
          !lines.slice(i, i + 7).some((l) => /\.catch\(|\.then\(/.test(l))
            ? [`${p}:${i + 1}`]
            : [],
        );
      });
    expect(bad).toEqual([]);
  });
});
