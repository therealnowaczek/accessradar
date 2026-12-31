/**
 * Translates English texts that the resolvers send to the UI (errors, risk and alert copy, why-paths,
 * change details, coverage notes). The backend stays English, so stored rows, exports and evidence
 * keep the raw text; this runs only at render time, never on values loaded into forms or exports.
 *
 * Every `server.*` key in en.ts is a source text, byte-identical to the backend string. `{0}`, `{1}`
 * mark values; templates are matched with plain string search (no RegExp from data, Semgrep rule).
 */
import { en } from './en';
import { t, type MessageKey } from './index';
import { PERMISSION_EN_TO_KEY } from './permissions';

type Template = { key: MessageKey; parts: string[]; weight: number };

let exact: Map<string, MessageKey> | null = null;
let templates: Template[] = [];

/** Splits "Scope too large ({0} items)" into literal parts around the positional placeholders. */
export function templateParts(source: string): string[] | null {
  const parts: string[] = [];
  let rest = source;
  let index = 0;
  for (;;) {
    const marker = `{${index}}`;
    const at = rest.indexOf(marker);
    if (at < 0) break;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + marker.length);
    index += 1;
  }
  parts.push(rest);
  return index === 0 ? null : parts;
}

function build() {
  if (exact) return;
  exact = new Map();
  templates = [];
  for (const [key, source] of Object.entries(en) as Array<[MessageKey, string]>) {
    if (!key.startsWith('server.')) continue;
    const parts = templateParts(source);
    if (!parts) exact.set(source, key);
    else templates.push({ key, parts, weight: parts.join('').length });
  }
  // Most specific first, so "Grant added in {0}" wins over a looser template.
  templates.sort((a, b) => b.weight - a.weight);
}

/** Values of `text` for the template `parts`, or null when it does not match. */
export function matchTemplate(parts: string[], text: string): string[] | null {
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  if (!text.startsWith(first) || !text.endsWith(last)) return null;
  const end = text.length - last.length;
  const values: string[] = [];
  let cursor = first.length;
  for (let i = 1; i < parts.length - 1; i += 1) {
    const literal = parts[i]!;
    if (!literal) return null; // adjacent placeholders are ambiguous
    const at = text.indexOf(literal, cursor + 1); // every value is at least one character
    if (at < 0 || at + literal.length > end) return null;
    values.push(text.slice(cursor, at));
    cursor = at + literal.length;
  }
  if (end <= cursor) return null;
  values.push(text.slice(cursor, end));
  return values;
}

function translate(text: string, depth: number): string {
  build();
  const key = exact!.get(text);
  if (key) return t(key);
  const perm = PERMISSION_EN_TO_KEY.get(text);
  if (perm) return t(perm);
  for (const tpl of templates) {
    const values = matchTemplate(tpl.parts, text);
    if (!values) continue;
    // The resolver inserts raw diagnostic details into this catch-all template.
    if (tpl.key === 'server.somethingWentWrong') return t('api.somethingWentWrong');
    // A why-path ("role “x” → scheme “y”") must not be swallowed whole by a single-hop template.
    if (!tpl.parts.join('').includes(' → ') && values.some((v) => v.includes(' → '))) continue;
    const vars: Record<string, string> = {};
    values.forEach((v, i) => {
      vars[String(i)] = depth < 2 ? translate(v, depth + 1) : v;
    });
    return t(tpl.key, vars);
  }
  return text;
}

/** Resolver failures can include internal diagnostics. Only known messages are safe for the UI. */
export function translatedError(text: string): string | undefined {
  build();
  if (exact!.has(text) || templates.some(({ parts }) => matchTemplate(parts, text) !== null))
    return translate(text, 0);
  return undefined;
}

/** Translated server text; unknown text (user data, names) is returned unchanged. */
export function trServer(text: string | null | undefined): string {
  if (!text) return text ?? '';
  return translate(text, 0);
}

/** A why-path such as "group “devs” → role “Developers” → scheme “Default”", hop by hop. */
export function trPath(text: string | null | undefined): string {
  if (!text) return text ?? '';
  const whole = trServer(text);
  if (whole !== text) return whole;
  return text
    .split(' → ')
    .map((hop) => trServer(hop))
    .join(' → ');
}
