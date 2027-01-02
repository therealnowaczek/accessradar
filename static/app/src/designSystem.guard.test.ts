import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Design-system guard (Radrly layout standard, chapter 12.1). Everything in the Custom UI is an
 * Atlassian Design System component or primitive styled with design tokens. The test fails on:
 *  1. raw <button|input|select|textarea|table|dialog> in TSX;
 *  2. hex / rgb() / rgba() / hsl() colour literals (TS, TSX, CSS);
 *  3. raw var(--ds-*) in TS/TSX (use token());
 *  4. legacy xcss();
 *  5. hand-rolled visually-hidden / sr-only classes (use @atlaskit/visually-hidden);
 *  6. stale allowlist entries (the lists may only shrink);
 *  7. @atlaskit/side-navigation (deprecated; use @atlaskit/navigation-system + side-nav-items);
 *  8. a language picker anywhere (the language follows the user's Jira settings);
 *  9. a full-page spinner (<Loading /> without compact, Spinner size="large" outside ui.tsx,
 *     `100vh - 160px`) or a Spinner without a label; first loads are skeletons.
 * AccessRadar extras for the v1.1 layout rules:
 * 10. z-index other than 1, the ADS "card" layer (100), or SidePanel blanket/modal (500/510);
 * 11. media-query breakpoints other than 1023 / 900 / 860 / 768 / 600 / 520 (table 1.7);
 * 12. own empty-state components or ad-hoc panels (only @atlaskit/empty-state and the shared
 *     LevelSidePanel in Drawer.tsx). `@atlaskit/drawer` width "wide" is forbidden; "narrow" only
 *     for the navigation overlay (AdminNav).
 * Layout-conformance additions (docs/layout-conformance.md):
 * 13. button order: ModalFooter = Cancel (subtle) then the primary/danger LAST (R-7.1);
 *     DrawerFooter = the primary FIRST and Cancel only through `onCancel` (R-7.4), and
 *     Drawer.tsx renders the children before the Cancel button;
 * 14. JS breakpoints (useMaxWidth / matchMedia) use the shared widths too (R-1.16);
 * 15. tables only through Table.tsx (DynamicTable in the horizontal-scroll wrapper; R-8.3, R-1.18);
 * 16. every EmptyState has a header, a description and an explicit heading level (R-8.5);
 * 17. no positive tabIndex (R-11.2); every <form> has noValidate (R-9.1);
 * 18. @atlaskit/badge only for counters (allowlist, none today) and Heading size="large" only
 *     for the page title in ui.tsx (R-8.10, R-3.3);
 * 19. date formatting only in format.ts (no Intl.DateTimeFormat / toLocaleDateString /
 *     toLocaleTimeString in views, no slicing formatted dates; R-6.1, R-6.3).
 * 20. the single-scroll layout (header not pinned, no fade, line stays) covers ≤768px AND the 200%
 *     zoom shape (compact ≤1023px with a short viewport): R-1.17, R-1.18, R-3.6; height
 *     breakpoints use the table 1.7 values too.
 * Rules 7-20 have exported detectors and a self-test, so the guard cannot pass by mistake.
 * Allowlists are counted per file and every entry says why.
 */
const ROOT = __dirname;
const PACKAGE_JSON = readFileSync(join(ROOT, '../../../package.json'), 'utf8');

type Allow = { count: number; why: string };
/** Raw elements, per file and tag. None today. */
const ELEMENT_ALLOWLIST: Record<string, Record<string, Allow>> = {};
/** Colour literals per file. */
const COLOR_ALLOWLIST: Record<string, Allow> = {
  'brand.tsx': { count: 3, why: 'AccessRadar logo SVG: fixed brand gradient and white glyph.' },
  'export/pdf.ts': {
    count: 2,
    why: 'PDF export (pdf-lib rgb()): print colours of the downloaded file, not the Jira UI.',
  },
};
/** Raw var(--ds-*) in TS/TSX per file. None today (Skeleton radii go through token()). */
const RAW_TOKEN_ALLOWLIST: Record<string, Allow> = {};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const sources = files(ROOT).map((path) => ({
  path: relative(ROOT, path),
  text: readFileSync(path, 'utf8')
    // Comments may mention literals (e.g. this rule); only code counts.
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ''),
}));

const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/g;
const RAW_CONTROL = /<(button|input|select|textarea|table|dialog)[\s>/]/g;
const RAW_TOKEN_VAR = /var\(--ds-/g;
const LEGACY_XCSS = /\bxcss\s*\(/;
const HIDDEN_CLASS =
  /className=["'{`][^"'}`]*\b(?:sr-only|visually-hidden)\b|\.(?:sr-only|visually-hidden)\b/;
const SIDE_NAVIGATION_IMPORT = /['"]@atlaskit\/side-navigation(?:\/[^'"]*)?['"]/;
const LANGUAGE_PICKER = [
  /\b(?:Language|Locale)(?:Picker|Select|Switcher|Menu)\b/,
  /\b(?:language|locale)[-_ ]?(?:picker|switch(?:er)?|select(?:or)?|menu|dropdown)\b/i,
  /\b(?:aria-)?label=["'{`]\s*['"`]?(?:language|locale)\b/i,
  /\{\s*(?:label|value):\s*['"`](?:en|pl|de|fr|es|it|pt|ja)(?:[-_][A-Za-z]{2})?['"`]/,
  /['"`](?:[\w-]+\.)*(?:language|languagePicker|localePicker)['"`]/,
  /\bsetLocale\s*\(|\bchangeLanguage\s*\(/,
];
const SUPPORTED_LOCALES = /\bSUPPORTED_LOCALES\b/;
const FULL_PAGE_LOADING = /<Loading\b(?![^>]*\bcompact\b)[^>]*>/g;
const SPINNER = /<Spinner\b[^>]*>/g;
const FULL_PAGE_HEIGHT = /100vh\s*-\s*160px/;

type Source = { path: string; text: string };
const lines = (s: Source, pattern: RegExp) =>
  s.text
    .split('\n')
    .filter((line) => pattern.test(line))
    .map((line) => `${s.path}: ${line.trim()}`);

/** Rule 7: imports of the deprecated @atlaskit/side-navigation (including subpaths). */
export function findSideNavigationImports(list: Source[]): string[] {
  return list
    .filter((s) => /\.tsx?$/.test(s.path))
    .flatMap((s) => lines(s, SIDE_NAVIGATION_IMPORT));
}

/** Rule 8: anything that lets the user pick a language (it follows the Jira settings). */
export function findLanguagePicker(list: Source[]): string[] {
  return list
    .filter((s) => /\.tsx?$/.test(s.path))
    .flatMap((s) => [
      ...LANGUAGE_PICKER.flatMap((pattern) => lines(s, pattern)),
      ...(s.path.startsWith('i18n/') ? [] : lines(s, SUPPORTED_LOCALES)),
    ]);
}

/** Rule 9: full-page spinners and unlabelled spinners. */
export function findFullPageSpinners(list: Source[]): string[] {
  return list.flatMap((s) => {
    const found = lines(s, FULL_PAGE_HEIGHT);
    if (!s.path.endsWith('.tsx')) return found;
    found.push(...(s.text.match(FULL_PAGE_LOADING) ?? []).map((m) => `${s.path}: ${m}`));
    found.push(
      ...(s.text.match(SPINNER) ?? [])
        .filter((m) => !/\blabel=/.test(m) || (/size=["']large["']/.test(m) && s.path !== 'ui.tsx'))
        .map((m) => `${s.path}: ${m}`),
    );
    return found;
  });
}

const CSS_Z_INDEX = /z-index:\s*([^;]+);/g;
const XCSS_Z_INDEX = /zIndex:\s*['"]?([^'",}\s]+)/g;
const ALLOWED_Z = new Set(['1', '100', 'card', '500', '510', 'blanket', 'modal']);
const MEDIA_WIDTH = /@media[^{]*\((?:max|min)-width:\s*(\d+)px\)/g;
const ALLOWED_BREAKPOINTS = new Set(['1023', '900', '860', '768', '600', '520']);
const OWN_EMPTY = /\bfunction\s+Empty\b|className=["'][^"']*\bempty-state\b|\.empty-state\b/;
/** Ad-hoc panels outside the shared SidePanel wrapper (Drawer.tsx). */
const OWN_DRAWER = /className=["'][^"']*\bdrawer-(?:panel|scrim)\b/;
const OWN_DIALOG = /role=["']dialog["']|aria-modal=/;
const SIDE_PANEL_FILE = 'Drawer.tsx';
const DRAWER_WIDTH = /<(?:Atlaskit)?Drawer\b[^>]*\bwidth=["']([^"']+)["']/g;

/** Rule 10: z-index values outside table 1.8 (1 and the ADS "card" layer). */
export function findZIndex(list: Source[]): string[] {
  return list.flatMap((s) =>
    [...s.text.matchAll(s.path.endsWith('.css') ? CSS_Z_INDEX : XCSS_Z_INDEX)]
      .map((m) => m[1].replace(/\/\*.*$/, '').trim())
      .filter((v) => !ALLOWED_Z.has(v))
      .map((v) => `${s.path}: z-index ${v}`),
  );
}

/** Rule 11: breakpoints outside table 1.7. */
export function findBreakpoints(list: Source[]): string[] {
  return list.flatMap((s) =>
    [...s.text.matchAll(MEDIA_WIDTH)]
      .filter((m) => !ALLOWED_BREAKPOINTS.has(m[1]))
      .map((m) => `${s.path}: ${m[0]}`),
  );
}

/**
 * Rule 12: own empty states / ad-hoc panels, or ADS Drawer that is not narrow nav (R-7.5).
 * SidePanel (Drawer.tsx) may use role=dialog; wide Drawer is always forbidden.
 */
export function findOwnSurfaces(list: Source[]): string[] {
  return list.flatMap((s) => [
    ...lines(s, OWN_EMPTY),
    ...lines(s, OWN_DRAWER),
    ...(s.path === SIDE_PANEL_FILE ? [] : lines(s, OWN_DIALOG)),
    ...[...s.text.matchAll(DRAWER_WIDTH)]
      .filter((m) => !(m[1] === 'narrow' && s.path === 'AdminNav.tsx'))
      .map((m) => `${s.path}: Drawer width="${m[1]}"`),
  ]);
}

const APPEARANCE = /appearance=["'](\w+)["']/g;
const PRIMARY_LIKE = new Set(['primary', 'danger', 'warning']);
const MODAL_FOOTER = /<ModalFooter\b[^>]*>([\s\S]*?)<\/ModalFooter>/g;
const DRAWER_FOOTER = /<DrawerFooter\b([\s\S]*?)<\/DrawerFooter>/g;
const CANCEL_CHILD = />\s*Cancel\s*</;
const appearances = (block: string) => [...block.matchAll(APPEARANCE)].map((m) => m[1]);

/** Rule 13: footer button order (modal: primary last; drawer: primary first, Cancel via onCancel). */
export function findFooterOrder(list: Source[]): string[] {
  return list
    .filter((s) => s.path.endsWith('.tsx'))
    .flatMap((s) => {
      const found: string[] = [];
      for (const m of s.text.matchAll(MODAL_FOOTER)) {
        const order = appearances(m[1]);
        const last = order[order.length - 1];
        if (order.some((a) => PRIMARY_LIKE.has(a)) && !PRIMARY_LIKE.has(last ?? ''))
          found.push(`${s.path}: ModalFooter primary is not last (${order.join(', ')})`);
      }
      for (const m of s.text.matchAll(DRAWER_FOOTER)) {
        const order = appearances(m[1]);
        if (order.some((a) => PRIMARY_LIKE.has(a)) && !PRIMARY_LIKE.has(order[0]))
          found.push(`${s.path}: DrawerFooter primary is not first (${order.join(', ')})`);
        if (CANCEL_CHILD.test(m[1]))
          found.push(`${s.path}: DrawerFooter Cancel passed as a child (use onCancel)`);
      }
      if (s.path === SIDE_PANEL_FILE) {
        const footer = s.text.slice(s.text.indexOf('export function DrawerFooter'));
        const children = footer.indexOf('{children}');
        const cancel = footer.indexOf('{onCancel ?');
        if (children < 0 || cancel < 0 || children > cancel)
          found.push(`${s.path}: DrawerFooter must render children before Cancel`);
      }
      return found;
    });
}

const JS_BREAKPOINT =
  /useMaxWidth\(\s*(\d+)\s*\)|matchMedia\??\.?\(\s*['"`]\((?:max|min)-width:\s*(\d+)px\)/g;

/** Rule 14: breakpoints in TS/TSX (useMaxWidth, matchMedia) outside table 1.7. */
export function findJsBreakpoints(list: Source[]): string[] {
  return list
    .filter((s) => /\.tsx?$/.test(s.path))
    .flatMap((s) =>
      [...s.text.matchAll(JS_BREAKPOINT)]
        .filter((m) => !ALLOWED_BREAKPOINTS.has(m[1] ?? m[2]))
        .map((m) => `${s.path}: ${m[0]}`),
    );
}

const DYNAMIC_TABLE_IMPORT = /from ['"]@atlaskit\/dynamic-table['"]/;

/** Rule 15: DynamicTable is imported only by Table.tsx (the horizontal-scroll wrapper). */
export function findDirectTables(list: Source[]): string[] {
  return list
    .filter((s) => /\.tsx?$/.test(s.path) && s.path !== 'Table.tsx')
    .flatMap((s) => lines(s, DYNAMIC_TABLE_IMPORT));
}

const EMPTY_STATE = /<EmptyState\b([\s\S]*?)\/>/g;

/** Rule 16: every EmptyState has a header, a description and an explicit heading level (R-8.5). */
export function findIncompleteEmptyStates(list: Source[]): string[] {
  return list
    .filter((s) => s.path.endsWith('.tsx'))
    .flatMap((s) =>
      [...s.text.matchAll(EMPTY_STATE)]
        .filter(
          (m) =>
            !/\bheader=/.test(m[1]) ||
            !/\bdescription=/.test(m[1]) ||
            !/\bheadingLevel=/.test(m[1]),
        )
        .map(() => `${s.path}: EmptyState without header, description or heading level`),
    );
}

const POSITIVE_TAB_INDEX = /tabIndex=\{?\s*["']?[1-9]/;
const FORM_TAG = /<form\b[^>]*>/g;

/** Rule 17: no positive tabIndex; every <form> has noValidate. */
export function findFocusAndFormIssues(list: Source[]): string[] {
  return list
    .filter((s) => s.path.endsWith('.tsx'))
    .flatMap((s) => [
      ...lines(s, POSITIVE_TAB_INDEX),
      ...(s.text.match(FORM_TAG) ?? [])
        .filter((tag) => !/\bnoValidate\b/.test(tag))
        .map((tag) => `${s.path}: ${tag} without noValidate`),
    ]);
}

/** Badge is for counters only (R-8.10). Per-file allowlist; none today. */
const BADGE_ALLOWLIST: Record<string, Allow> = {};
const BADGE_IMPORT = /from ['"]@atlaskit\/badge['"]/;
const LARGE_HEADING = /<Heading\b[^>]*\bsize=["'](?:large|xlarge|xxlarge)["']/;

/** Rule 18: Badge only from the allowlist; large headings only for the page title (ui.tsx). */
export function findBadgeAndHeadingIssues(list: Source[]): string[] {
  return list
    .filter((s) => s.path.endsWith('.tsx'))
    .flatMap((s) => [
      ...(BADGE_ALLOWLIST[s.path] ? [] : lines(s, BADGE_IMPORT)),
      ...(s.path === 'ui.tsx' ? [] : lines(s, LARGE_HEADING)),
    ]);
}

const AD_HOC_DATE =
  /\bIntl\.DateTimeFormat\s*\(|\.toLocale(?:Date|Time)String\s*\(|formatLocal\([^)]*\)\s*\.\s*(?:split|slice|substring)\b/;

/** Rule 19: dates are formatted only by the helpers in format.ts (Jira locale and time zone). */
export function findAdHocDates(list: Source[]): string[] {
  return list
    .filter((s) => /\.tsx?$/.test(s.path) && s.path !== 'format.ts')
    .flatMap((s) => lines(s, AD_HOC_DATE));
}

/** The one media query of the single-scroll block in styles.css (≤768px or 200% zoom). */
export const SINGLE_SCROLL_MEDIA =
  '@media (max-width: 768px), (max-width: 1023px) and (max-height: 600px)';
const MEDIA_HEIGHT = /\((?:max|min)-height:\s*(\d+)px\)/g;
/** What the single-scroll block must switch off: the pinned frame, nested scrolls and the fades. */
const SINGLE_SCROLL_NEEDS: Array<[string, RegExp]> = [
  ['frame height auto', /\.page-frame[^{]*\{[^}]*height:\s*auto/],
  ['header fade off', /\.page-header::after[^{]*\{[^}]*content:\s*none/],
  ['tab fade off', /\.page-tabs \[role='tablist'\]::after[^{]*\{[^}]*content:\s*none/],
  ['one scroll', /\.page-scroll[^{]*\{[^}]*overflow:\s*visible/],
];

/** Body of the `@media … {` block that starts at `start` (brace counting). */
function blockAt(text: string, start: number): string {
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

/** Rule 20: single scroll at ≤768px and at 200% zoom; height breakpoints from table 1.7. */
export function findSingleScrollIssues(list: Source[]): string[] {
  const css = list.find((s) => s.path === 'styles.css');
  if (!css) return ['styles.css: missing'];
  const found = [...css.text.matchAll(MEDIA_HEIGHT)]
    .filter((m) => !ALLOWED_BREAKPOINTS.has(m[1]))
    .map((m) => `styles.css: ${m[0]}`);
  const start = css.text.indexOf(`${SINGLE_SCROLL_MEDIA} {`);
  if (start < 0) return [...found, `styles.css: no "${SINGLE_SCROLL_MEDIA}" block`];
  const block = blockAt(css.text, start);
  for (const [what, pattern] of SINGLE_SCROLL_NEEDS)
    if (!pattern.test(block)) found.push(`styles.css: single-scroll block lacks ${what}`);
  return found;
}

const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;

const hits = (filter: (path: string) => boolean, pattern: RegExp) =>
  sources
    .filter((s) => filter(s.path))
    .flatMap((s) =>
      s.text
        .split('\n')
        .filter((line) => pattern.test(line))
        .map((line) => `${s.path}: ${line.trim()}`),
    );

const isTsx = (p: string) => p.endsWith('.tsx');
const isScript = (p: string) => /\.tsx?$/.test(p);

// ---------------------------------------------------------------------------------------------
// Design Language v2.0 (layout-standard.md 12.1, checklist points 10-15):
// 21. manifest.yml declares permissions.content.styles: [unsafe-inline] (point 10);
// 22. no [role='dialog'] CSS rule that does not exclude the @atlaskit/drawer nav overlay (point 11);
// 23. every <DatePicker has an explicit placeholder prop (point 12, R-6.7);
// 24. the 12 canonical locales exist with identical keys, and no language switcher (point 13);
// 25. no mode/status/edition lozenge in PageHeader (R-3.9) and no leading icons (elemBefore)
//     on sidebar items (R-2.7) (point 14);
// 26. no user-facing chronological SQL list sorted only by an auto-increment id DESC (point 15,
//     R-15.1), unless allowlisted with a why.
// ---------------------------------------------------------------------------------------------
const REPO = join(ROOT, '../../..');
const MANIFEST = readFileSync(join(REPO, 'manifest.yml'), 'utf8');

function walk(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path, pattern);
    return pattern.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}
const stripComments = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

/** v2.0 point 10: Forge CSP strips Atlaskit runtime styles without unsafe-inline styles. */
export function findMissingUnsafeInlineStyles(manifest: string): string[] {
  const lines = manifest.split('\n');
  const start = lines.findIndex((l) => /^permissions:\s*$/.test(l));
  if (start < 0) return ['manifest.yml: no permissions block'];
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\S/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const block = lines.slice(start + 1, end);
  const content = block.findIndex((l) => /^ {2}content:\s*$/.test(l));
  if (content < 0) return ['manifest.yml: permissions.content missing'];
  const rest = block.slice(content + 1);
  const stop = rest.findIndex((l) => /^ {2}\S/.test(l));
  const contentBlock = (stop < 0 ? rest : rest.slice(0, stop)).join('\n');
  const inline = /styles:\s*\[\s*['"]?unsafe-inline['"]?\s*\]/.test(contentBlock);
  const listItem = /styles:\s*\n\s*-\s*['"]?unsafe-inline['"]?/.test(contentBlock);
  return inline || listItem
    ? []
    : ['manifest.yml: permissions.content.styles must include unsafe-inline'];
}

/** v2.0 point 11: a [role='dialog'] rule must exclude the nav drawer (R-2.6b). */
export function findUnscopedDialogRules(list: Source[]): string[] {
  const out: string[] = [];
  for (const s of list.filter((x) => x.path.endsWith('.css'))) {
    const re = /([^{}]*\[role\s*=\s*['"]?dialog['"]?\][^{}]*)\{/g;
    for (const m of s.text.matchAll(re)) {
      const bad = m[1]
        .split(',')
        .filter(
          (p) =>
            /\[role\s*=\s*['"]?dialog['"]?\]/.test(p) &&
            !/:not\([^)]*(?:drawer|nav-drawer)[^)]*\)/i.test(p),
        );
      if (bad.length) out.push(s.path + ': ' + bad.map((b) => b.trim()).join(', '));
    }
  }
  return out;
}

/** Opening tags of <Name ...>, tolerating nested braces and quoted strings. */
function openingTags(text: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp('<' + name + '\\b', 'g');
  for (const m of text.matchAll(re)) {
    let depth = 0;
    let quote = '';
    for (let i = m.index! + m[0].length; i < text.length; i++) {
      const c = text[i];
      if (quote) {
        if (c === quote) quote = '';
        continue;
      }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) {
        out.push(text.slice(m.index!, i + 1));
        break;
      }
    }
  }
  return out;
}

/** v2.0 point 12: every DatePicker passes placeholder (otherwise Atlaskit shows 2/18/1993). */
export function findDatePickersWithoutPlaceholder(list: Source[]): string[] {
  return list
    .filter((s) => s.path.endsWith('.tsx'))
    .flatMap((s) =>
      openingTags(s.text, 'DatePicker')
        .filter((tag) => !/\bplaceholder\s*=/.test(tag))
        .map((tag) => s.path + ': ' + tag.replace(/\s+/g, ' ').slice(0, 80)),
    );
}

const CANONICAL_LOCALES = [
  'en',
  'de',
  'ja',
  'fr',
  'es',
  'pt-BR',
  'pl',
  'ko',
  'it',
  'nl',
  'zh-CN',
  'zh-TW',
];
const LOCALE_FILE: Record<string, string> = {
  en: 'en',
  de: 'de-DE',
  ja: 'ja-JP',
  fr: 'fr-FR',
  es: 'es-ES',
  'pt-BR': 'pt-BR',
  pl: 'pl-PL',
  ko: 'ko-KR',
  it: 'it-IT',
  nl: 'nl-NL',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
};

/** v2.0 point 13: all 12 canonical locales present with exactly the English keys. */
export function findLocaleParityIssues(
  english: Record<string, string>,
  catalogs: Record<string, Record<string, string> | null>,
): string[] {
  const out: string[] = [];
  const enKeys = Object.keys(english);
  for (const locale of CANONICAL_LOCALES) {
    if (locale === 'en') continue;
    const cat = catalogs[locale];
    if (!cat) {
      out.push(locale + ': missing catalog');
      continue;
    }
    const keys = new Set(Object.keys(cat));
    const missing = enKeys.filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !(k in english));
    if (missing.length)
      out.push(locale + ': missing ' + missing.length + ' keys, e.g. ' + missing[0]);
    if (extra.length) out.push(locale + ': unknown ' + extra.length + ' keys, e.g. ' + extra[0]);
  }
  return out;
}

function loadCatalogs() {
  const dir = join(ROOT, 'i18n/locales');
  const present = new Set(readdirSync(dir));
  const catalogs: Record<string, Record<string, string> | null> = {};
  for (const locale of CANONICAL_LOCALES) {
    const file = LOCALE_FILE[locale] + '.json';
    catalogs[locale] = present.has(file) ? JSON.parse(readFileSync(join(dir, file), 'utf8')) : null;
  }
  return catalogs;
}

const STATUS_BADGE = /<(?:Lozenge|Pill|Badge|AdvancedBadge)\b/;

/**
 * PageHeader status badges that are the workflow state of one opened record (not an app mode,
 * posture or edition). Counted per file; a new badge in the same file still fails.
 */
const PAGE_HEADER_STATUS_ALLOWLIST: Record<string, { count: number; why: string }> = {
  'views/ReviewsView.tsx': {
    count: 1,
    why: 'Review detail header shows the lifecycle state (open / signed) of that one review record, not an app mode, posture or edition badge.',
  },
};

/** v2.0 point 14a: no status/mode/edition lozenge passed to PageHeader (R-3.9). */
export function findPageHeaderStatusBadges(
  list: Source[],
  allow: Record<string, { count: number; why: string }> = PAGE_HEADER_STATUS_ALLOWLIST,
): string[] {
  const out: string[] = [];
  for (const s of list.filter((x) => x.path.endsWith('.tsx'))) {
    const hits = openingTags(s.text, 'PageHeader').filter(
      (tag) => /\bstatus\s*=/.test(tag) && STATUS_BADGE.test(tag),
    ).length;
    const allowed = allow[s.path]?.count ?? 0;
    if (hits > allowed)
      out.push(s.path + ': ' + hits + ' PageHeader status badges (allowed ' + allowed + ')');
  }
  return out;
}

/** v2.0 point 14b: sidebar items are text-only; only the ADS collapse placeholder is allowed. */
export function findSidebarItemIcons(list: Source[]): string[] {
  return list
    .filter((s) => /Nav\.tsx$/.test(s.path))
    .flatMap((s) =>
      [...s.text.matchAll(/\belemBefore\s*=\s*\{([^}]*)\}/g)]
        .filter((m) => m[1].trim() !== 'COLLAPSE_ELEM_BEFORE')
        .map((m) => s.path + ': elemBefore={' + m[1].trim() + '}'),
    );
}

/** Queries sorted only by an auto-increment id that are not user-facing chronological lists. */
const ID_ORDER_ALLOWLIST: Record<string, { count: number; why: string }> = {};

/** v2.0 point 15: ORDER BY [alias.]id DESC as the only sort key (R-15.1). */
export function findIdOnlyChronologicalSorts(
  list: Source[],
  allow: Record<string, { count: number; why: string }> = ID_ORDER_ALLOWLIST,
): string[] {
  const out: string[] = [];
  for (const s of list.filter((x) => /\.tsx?$/.test(x.path))) {
    const hits = [...s.text.matchAll(/ORDER\s+BY\s+(?:[A-Za-z_]\w*\.)?id\s+DESC\b(?!\s*,)/gi)];
    const allowed = allow[s.path]?.count ?? 0;
    if (hits.length > allowed)
      out.push(s.path + ': ' + hits.length + ' id-only DESC sorts (allowed ' + allowed + ')');
  }
  return out;
}

const serverSources: Source[] = walk(join(REPO, 'src'), /\.tsx?$/).map((path) => ({
  path: relative(REPO, path),
  text: stripComments(readFileSync(path, 'utf8')),
}));

describe('design system guard (Radrly layout standard)', () => {
  it('names the shared settings edit action with its visible label and section', () => {
    const source = readFileSync(join(ROOT, 'views/SettingsView.tsx'), 'utf8');
    expect(source).toContain("aria-label={t('settings.edit') + ' · ' + title}");
  });

  it('keeps the row menu keyboard exit when rendering outside the narrow action cell', () => {
    const source = readFileSync(join(ROOT, 'components.tsx'), 'utf8');
    const menu = source.slice(
      source.indexOf('export function RowActions'),
      source.indexOf('</DropdownMenu>', source.indexOf('export function RowActions')),
    );
    expect(menu).toContain('isOpen={open}');
    expect(menu).toContain("event.key === 'Tab'");
    expect(menu).toContain('setOpen(false)');
    expect(menu).not.toMatch(/\b(shouldFitContainer|shouldRenderToParent)\b/);
  });

  it('scans the UI sources', () => {
    expect(sources.length).toBeGreaterThan(10);
  });

  it('1. renders no raw button/input/select/textarea/table/dialog (use ADS components)', () => {
    const over = sources.filter(isTsxSource).flatMap((s) => {
      const counts: Record<string, number> = {};
      for (const m of s.text.matchAll(RAW_CONTROL)) counts[m[1]] = (counts[m[1]] ?? 0) + 1;
      return Object.entries(counts)
        .filter(([tag, n]) => n > (ELEMENT_ALLOWLIST[s.path]?.[tag]?.count ?? 0))
        .map(([tag, n]) => `${s.path}: ${n} <${tag}>`);
    });
    expect(over).toEqual([]);
  });

  it('2. has no hex, rgb() or hsl() colour literals outside the allowlist', () => {
    const over = sources
      .map((s) => ({ path: s.path, n: count(s.text, COLOUR_LITERAL) }))
      .filter(({ path, n }) => n > (COLOR_ALLOWLIST[path]?.count ?? 0))
      .map(({ path, n }) => `${path}: ${n} colour literal(s)`);
    expect(over).toEqual([]);
  });

  it('3. uses token() instead of raw var(--ds-*) in TS/TSX (CSS glue may use the variables)', () => {
    const over = sources
      .filter((s) => isScript(s.path))
      .map((s) => ({ path: s.path, n: count(s.text, RAW_TOKEN_VAR) }))
      .filter(({ path, n }) => n > (RAW_TOKEN_ALLOWLIST[path]?.count ?? 0))
      .map(({ path, n }) => `${path}: ${n} raw var(--ds-*)`);
    expect(over).toEqual([]);
  });

  it('4. never uses legacy xcss()', () => {
    expect(hits(() => true, LEGACY_XCSS)).toEqual([]);
    expect(PACKAGE_JSON).toMatch(/"@atlaskit\/css"\s*:/);
  });

  it('5. has no hand-rolled screen-reader classes (use @atlaskit/visually-hidden)', () => {
    expect(hits(() => true, HIDDEN_CLASS)).toEqual([]);
  });

  it('6. has no stale allowlist entries and every entry says why', () => {
    const stale: string[] = [];
    for (const [path, tags] of Object.entries(ELEMENT_ALLOWLIST)) {
      const s = sources.find((x) => x.path === path);
      for (const [tag, allow] of Object.entries(tags)) {
        const n = s ? [...s.text.matchAll(RAW_CONTROL)].filter((m) => m[1] === tag).length : 0;
        if (n !== allow.count || !allow.why) stale.push(`${path} <${tag}>: ${n} vs ${allow.count}`);
      }
    }
    const checkCounts = (list: Record<string, Allow>, pattern: RegExp, label: string) => {
      for (const [path, allow] of Object.entries(list)) {
        const s = sources.find((x) => x.path === path);
        const n = s ? count(s.text, pattern) : 0;
        if (n !== allow.count || !allow.why) stale.push(`${label} ${path}: ${n} vs ${allow.count}`);
      }
    };
    checkCounts(COLOR_ALLOWLIST, COLOUR_LITERAL, 'colour');
    checkCounts(RAW_TOKEN_ALLOWLIST, RAW_TOKEN_VAR, 'raw token');
    expect(stale).toEqual([]);
  });

  it('7. never imports the deprecated @atlaskit/side-navigation', () => {
    expect(findSideNavigationImports(sources)).toEqual([]);
    expect(PACKAGE_JSON).not.toMatch(/"@atlaskit\/side-navigation"\s*:/);
  });

  it('8. has no language picker (language follows the Jira user settings, English fallback)', () => {
    expect(findLanguagePicker(sources)).toEqual([]);
  });

  it('9. never shows a full-page spinner; every Spinner has a label', () => {
    expect(findFullPageSpinners(sources)).toEqual([]);
  });

  it('10. uses only z-index 1, card (100), or SidePanel blanket/modal (500/510)', () => {
    expect(findZIndex(sources)).toEqual([]);
  });

  it('11. uses only the shared breakpoints 1023/900/860/768/600/520', () => {
    expect(findBreakpoints(sources)).toEqual([]);
  });

  it('12. has no own empty states or ad-hoc panels; SidePanel only; Drawer narrow for nav', () => {
    expect(findOwnSurfaces(sources)).toEqual([]);
  });

  it('13. orders footer buttons: modal primary last, drawer primary first + Cancel via onCancel', () => {
    expect(findFooterOrder(sources)).toEqual([]);
  });

  it('14. uses only the shared breakpoints in JS media queries too', () => {
    expect(findJsBreakpoints(sources)).toEqual([]);
  });

  it('15. renders tables only through Table.tsx (horizontal-scroll wrapper)', () => {
    expect(findDirectTables(sources)).toEqual([]);
  });

  it('16. gives every EmptyState a header, a description and an explicit heading level', () => {
    expect(findIncompleteEmptyStates(sources)).toEqual([]);
  });

  it('17. has no positive tabIndex and every form has noValidate', () => {
    expect(findFocusAndFormIssues(sources)).toEqual([]);
  });

  it('18. uses Badge only for counters and Heading large only for the page title', () => {
    expect(findBadgeAndHeadingIssues(sources)).toEqual([]);
    for (const [path, allow] of Object.entries(BADGE_ALLOWLIST)) {
      const s = sources.find((x) => x.path === path);
      expect(s && BADGE_IMPORT.test(s.text) && allow.why ? path : `stale ${path}`).toBe(path);
    }
  });

  it('19. formats dates only through format.ts (Jira locale and time zone)', () => {
    expect(findAdHocDates(sources)).toEqual([]);
  });

  it('20. unpins the header (line stays, no fade) at ≤768px and at 200% zoom', () => {
    expect(findSingleScrollIssues(sources)).toEqual([]);
  });

  it('detects the patterns it guards against (rules 13-20)', () => {
    const src = (path: string, text: string) => [{ path, text }];
    const modal = (body: string) => src('a.tsx', `<ModalFooter>${body}</ModalFooter>`);
    expect(
      findFooterOrder(
        modal(
          '<Button appearance="subtle">Cancel</Button><Button appearance="primary">Save</Button>',
        ),
      ),
    ).toHaveLength(0);
    expect(
      findFooterOrder(
        modal(
          '<Button appearance="primary">Save</Button><Button appearance="subtle">Cancel</Button>',
        ),
      ),
    ).toHaveLength(1);
    const drawer = (attrs: string, body: string) =>
      src('a.tsx', `<DrawerFooter${attrs}>${body}</DrawerFooter>`);
    expect(
      findFooterOrder(
        drawer(' onCancel={() => close()}', '<Button appearance="primary">Save</Button>'),
      ),
    ).toHaveLength(0);
    expect(
      findFooterOrder(
        drawer(
          '',
          '<Button appearance="subtle">Back</Button><Button appearance="primary">Save</Button>',
        ),
      ),
    ).toHaveLength(1);
    expect(
      findFooterOrder(
        drawer('', '<Button appearance="primary">Save</Button><Button onClick={x}>Cancel</Button>'),
      ),
    ).toHaveLength(1);
    expect(
      findFooterOrder(
        src(
          'Drawer.tsx',
          'export function DrawerFooter() { {onCancel ? (<B/>) : null} {children} }',
        ),
      ),
    ).toHaveLength(1);
    expect(findJsBreakpoints(src('a.tsx', 'useMaxWidth(899)'))).toHaveLength(1);
    expect(findJsBreakpoints(src('a.tsx', 'useMaxWidth(900)'))).toHaveLength(0);
    expect(findJsBreakpoints(src('a.ts', "window.matchMedia('(max-width: 700px)')"))).toHaveLength(
      1,
    );
    expect(
      findJsBreakpoints(src('a.ts', "matchMedia?.('(prefers-reduced-motion: reduce)')")),
    ).toHaveLength(0);
    expect(findDirectTables(src('a.tsx', "import T from '@atlaskit/dynamic-table';"))).toHaveLength(
      1,
    );
    expect(
      findDirectTables(src('Table.tsx', "import T from '@atlaskit/dynamic-table';")),
    ).toHaveLength(0);
    expect(findIncompleteEmptyStates(src('a.tsx', '<EmptyState header="x" />'))).toHaveLength(1);
    expect(
      findIncompleteEmptyStates(src('a.tsx', '<EmptyState header="x" description="y." />')),
    ).toHaveLength(1);
    expect(
      findIncompleteEmptyStates(
        src('a.tsx', '<EmptyState headingLevel={2} header="x" description="y." />'),
      ),
    ).toHaveLength(0);
    expect(findFocusAndFormIssues(src('a.tsx', '<Box tabIndex={2}>'))).toHaveLength(1);
    expect(findFocusAndFormIssues(src('a.tsx', '<div tabIndex={-1}>'))).toHaveLength(0);
    expect(findFocusAndFormIssues(src('a.tsx', '<form onSubmit={x}>'))).toHaveLength(1);
    expect(findFocusAndFormIssues(src('a.tsx', '<form {...p} noValidate>'))).toHaveLength(0);
    expect(
      findBadgeAndHeadingIssues(src('a.tsx', "import Badge from '@atlaskit/badge';")),
    ).toHaveLength(1);
    expect(findBadgeAndHeadingIssues(src('a.tsx', '<Heading size="large">'))).toHaveLength(1);
    expect(findBadgeAndHeadingIssues(src('ui.tsx', '<Heading size="large" as="h1">'))).toHaveLength(
      0,
    );
    expect(findAdHocDates(src('a.tsx', "new Intl.DateTimeFormat('en-GB')"))).toHaveLength(1);
    expect(findAdHocDates(src('a.tsx', "formatLocal(x).split(',')[0]"))).toHaveLength(1);
    expect(findAdHocDates(src('a.tsx', 'd.toLocaleDateString()'))).toHaveLength(1);
    expect(findAdHocDates(src('a.tsx', 'n.toLocaleString()'))).toHaveLength(0);
    expect(findAdHocDates(src('format.ts', "new Intl.DateTimeFormat('en-GB')"))).toHaveLength(0);
    const unpin = `{ .page-frame { height: auto; } .page-header::after, .page-tabs [role='tablist']::after { content: none; } .page-scroll { overflow: visible; } }`;
    expect(findSingleScrollIssues(src('styles.css', `${SINGLE_SCROLL_MEDIA} ${unpin}`))).toEqual(
      [],
    );
    // Width only (the E2E 1.9 bug): the 200% zoom shape on a 1920px screen stays pinned.
    expect(
      findSingleScrollIssues(src('styles.css', `@media (max-width: 768px) ${unpin}`)),
    ).toHaveLength(1);
    expect(
      findSingleScrollIssues(
        src('styles.css', `${SINGLE_SCROLL_MEDIA} { .page-frame { height: auto; } }`),
      ),
    ).toHaveLength(3);
    expect(
      findSingleScrollIssues(
        src('styles.css', `${SINGLE_SCROLL_MEDIA} ${unpin} @media (max-height: 700px) {}`),
      ),
    ).toEqual(['styles.css: (max-height: 700px)']);
  });

  it('detects violations (self-check)', () => {
    const one = (pattern: RegExp, text: string) =>
      new RegExp(pattern.source, pattern.flags.replace('g', '')).test(text);
    expect(one(COLOUR_LITERAL, 'color: #172b4d;')).toBe(true);
    expect(one(COLOUR_LITERAL, 'background: rgba(9, 30, 66, 0.35)')).toBe(true);
    expect(one(COLOUR_LITERAL, "color={token('color.text')}")).toBe(false);
    expect(one(RAW_CONTROL, '<button onClick')).toBe(true);
    expect(LEGACY_XCSS.test('const legacy = xcss({});')).toBe(true);
    expect(LEGACY_XCSS.test("import '@atlaskit/css-reset';")).toBe(false);
    expect(SIDE_NAVIGATION_IMPORT.test("from '@atlaskit/side-navigation';")).toBe(true);
    expect(SIDE_NAVIGATION_IMPORT.test("from '@atlaskit/side-nav-items/menu-list';")).toBe(false);
    expect(LANGUAGE_PICKER.some((p) => p.test('<LanguagePicker />'))).toBe(true);
    expect(LANGUAGE_PICKER.some((p) => p.test('<Select aria-label="Language"'))).toBe(true);
    expect(LANGUAGE_PICKER.some((p) => p.test("{ label: 'pl', value: 'pl' }"))).toBe(true);
    expect(LANGUAGE_PICKER.some((p) => p.test('locale="en-GB"'))).toBe(false);
    expect(one(FULL_PAGE_LOADING, '<Loading />')).toBe(true);
    expect(one(FULL_PAGE_LOADING, '<Loading compact />')).toBe(false);
  });

  it('detects the patterns it guards against (rules 7-12)', () => {
    const src = (path: string, text: string) => [{ path, text }];
    expect(
      findSideNavigationImports(src('a.tsx', "import x from '@atlaskit/side-navigation/section';")),
    ).toHaveLength(1);
    expect(findLanguagePicker(src('a.tsx', '<LanguageSelect />'))).not.toHaveLength(0);
    expect(findLanguagePicker(src('a.tsx', "t('settings.languagePicker')"))).not.toHaveLength(0);
    expect(findLanguagePicker(src('a.tsx', 'SUPPORTED_LOCALES.map(x)'))).not.toHaveLength(0);
    expect(findLanguagePicker(src('i18n/x.ts', 'SUPPORTED_LOCALES.map(x)'))).toHaveLength(0);
    expect(findFullPageSpinners(src('a.tsx', '<Loading />'))).not.toHaveLength(0);
    expect(findFullPageSpinners(src('a.tsx', '<Spinner size="large" label="x" />'))).toHaveLength(
      1,
    );
    expect(findFullPageSpinners(src('a.css', 'min-height: calc(100vh - 160px);'))).not.toHaveLength(
      0,
    );
    expect(
      findFullPageSpinners(src('a.tsx', '<Spinner size="small" label="Saving" />')),
    ).toHaveLength(0);
    expect(findZIndex(src('a.css', 'z-index: 3;'))).not.toHaveLength(0);
    expect(findZIndex(src('a.css', 'z-index: 100; /* layer card */'))).toHaveLength(0);
    expect(findZIndex(src('a.tsx', "xcss({ zIndex: '200' })"))).not.toHaveLength(0);
    expect(findBreakpoints(src('a.css', '@media (max-width: 700px) {'))).not.toHaveLength(0);
    expect(findBreakpoints(src('a.css', '@media (max-width: 1023px) {'))).toHaveLength(0);
    expect(findOwnSurfaces(src('a.tsx', 'export function Empty() {'))).not.toHaveLength(0);
    expect(findOwnSurfaces(src('a.tsx', '<div role="dialog">'))).not.toHaveLength(0);
    expect(findOwnSurfaces(src('Drawer.tsx', '<div role="dialog">'))).toHaveLength(0);
    expect(findOwnSurfaces(src('a.tsx', '<Drawer isOpen width="medium">'))).not.toHaveLength(0);
    expect(findOwnSurfaces(src('a.tsx', '<AtlaskitDrawer isOpen width="wide">'))).not.toHaveLength(
      0,
    );
    expect(
      findOwnSurfaces(src('AdminNav.tsx', '<Drawer isOpen width="narrow" label="Nav">')),
    ).toHaveLength(0);
  });
  describe('Design Language v2.0 (12.1 points 10-15)', () => {
    it('21. manifest.yml declares permissions.content.styles: [unsafe-inline]', () => {
      expect(findMissingUnsafeInlineStyles(MANIFEST)).toEqual([]);
    });
    it('22. no [role=dialog] CSS rule without excluding the nav drawer', () => {
      expect(findUnscopedDialogRules(sources)).toEqual([]);
    });
    it('23. every DatePicker has an explicit placeholder', () => {
      expect(findDatePickersWithoutPlaceholder(sources)).toEqual([]);
    });
    it('24. ships the 12 canonical locales with identical keys and no language switcher', async () => {
      const { en } = await import('./i18n/en');
      expect(findLocaleParityIssues(en, loadCatalogs())).toEqual([]);
      expect(findLanguagePicker(sources)).toEqual([]);
    });
    it('25. no status lozenge in PageHeader and no leading icons on sidebar items', () => {
      expect(findPageHeaderStatusBadges(sources)).toEqual([]);
      for (const [file, entry] of Object.entries(PAGE_HEADER_STATUS_ALLOWLIST)) {
        expect(entry.why.length, file).toBeGreaterThan(10);
        const stale = findPageHeaderStatusBadges(
          sources.filter((x) => x.path === file),
          {},
        );
        expect(stale.length, 'stale allowlist entry ' + file).toBe(entry.count ? 1 : 0);
      }
      expect(findSidebarItemIcons(sources)).toEqual([]);
    });
    it('26. no chronological SQL list sorted only by auto-increment id DESC (R-15.1)', () => {
      expect(findIdOnlyChronologicalSorts(serverSources)).toEqual([]);
      for (const [file, entry] of Object.entries(ID_ORDER_ALLOWLIST)) {
        expect(entry.why.length, file).toBeGreaterThan(10);
        const hits = [
          ...(serverSources.find((s) => s.path === file)?.text ?? '').matchAll(
            /ORDER\s+BY\s+(?:[A-Za-z_]\w*\.)?id\s+DESC\b(?!\s*,)/gi,
          ),
        ];
        expect(hits.length, 'stale allowlist entry ' + file).toBe(entry.count);
      }
    });

    it('detects the v2.0 patterns it guards against (points 10-15)', () => {
      const src = (path: string, text: string) => [{ path, text }];
      expect(
        findMissingUnsafeInlineStyles('permissions:\n  scopes:\n    - read:jira-work\n'),
      ).toHaveLength(1);
      expect(
        findMissingUnsafeInlineStyles(
          'permissions:\n  content:\n    styles:\n      - unsafe-inline\napp:\n  id: x\n',
        ),
      ).toEqual([]);
      expect(
        findMissingUnsafeInlineStyles('permissions:\n  content:\n    styles: [unsafe-inline]\n'),
      ).toEqual([]);
      expect(
        findMissingUnsafeInlineStyles('permissions:\n  scopes:\n    - unsafe-inline\n'),
      ).toHaveLength(1);

      expect(findUnscopedDialogRules(src('a.css', "[role='dialog'] { width: 1px; }"))).toHaveLength(
        1,
      );
      expect(
        findUnscopedDialogRules(
          src('a.css', "[role='dialog']:not([data-testid='app-nav-drawer']) { width: 1px; }"),
        ),
      ).toEqual([]);

      expect(
        findDatePickersWithoutPlaceholder(src('a.tsx', '<DatePicker value={v} />')),
      ).toHaveLength(1);
      expect(
        findDatePickersWithoutPlaceholder(
          src('a.tsx', '<DatePicker onChange={(e) => f(e > 1)} placeholder={p} />'),
        ),
      ).toEqual([]);

      expect(findLocaleParityIssues({ a: '1', b: '2' }, { de: { a: '1' } })).not.toHaveLength(0);
      const full = Object.fromEntries(
        CANONICAL_LOCALES.filter((l) => l !== 'en').map((l) => [l, { a: '1' }]),
      );
      expect(findLocaleParityIssues({ a: '1' }, full)).toEqual([]);
      expect(findLocaleParityIssues({ a: '1' }, { ...full, pl: null })).toContain(
        'pl: missing catalog',
      );

      expect(
        findPageHeaderStatusBadges(
          src('a.tsx', '<PageHeader title="x" status={<Pill>On</Pill>} />'),
        ),
      ).toHaveLength(1);
      expect(findPageHeaderStatusBadges(src('a.tsx', '<PageHeader title="x" />'))).toEqual([]);
      expect(
        findSidebarItemIcons(src('AdminNav.tsx', '<ButtonMenuItem elemBefore={<Icon />} />')),
      ).toHaveLength(1);
      expect(
        findSidebarItemIcons(
          src('AdminNav.tsx', '<ButtonMenuItem elemBefore={COLLAPSE_ELEM_BEFORE} />'),
        ),
      ).toEqual([]);

      expect(
        findIdOnlyChronologicalSorts(
          src('db/a.ts', 'SELECT * FROM t ORDER BY id DESC LIMIT 5'),
          {},
        ),
      ).toHaveLength(1);
      expect(
        findIdOnlyChronologicalSorts(src('db/a.ts', 'SELECT * FROM t ORDER BY a.id DESC'), {}),
      ).toHaveLength(1);
      expect(
        findIdOnlyChronologicalSorts(
          src('db/a.ts', 'SELECT * FROM t ORDER BY at DESC, id DESC'),
          {},
        ),
      ).toEqual([]);
      expect(
        findIdOnlyChronologicalSorts(src('db/a.ts', 'SELECT * FROM t ORDER BY id LIMIT 5'), {}),
      ).toEqual([]);
    });
  });
});

function isTsxSource(s: { path: string }) {
  return isTsx(s.path);
}
