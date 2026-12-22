import { AsyncLocalStorage } from 'node:async_hooks';
import { getAppContext } from '@forge/api';

const INSTALLATION_ARI_RE =
  /^ari:cloud:ecosystem::installation\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const UUID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;
type ConsoleMethod = (typeof CONSOLE_METHODS)[number];

const WRAPPED = Symbol.for('accessradar.logContext.wrapped');

type ConsoleFn = ((...args: unknown[]) => void) & { [WRAPPED]?: boolean };

const store = new AsyncLocalStorage<string | undefined>();

/**
 * Validates that `raw` is a real Forge installation ARI (`ari:cloud:ecosystem::installation/<uuid>`)
 * or plain UUID, and returns its 8-character lowercase hex shortId. Rejects any other string so
 * cloudIds, accountIds, emails, or arbitrary text are never emitted as installation tags.
 */
export function parseInstallationShortId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = INSTALLATION_ARI_RE.exec(trimmed) ?? UUID_RE.exec(trimmed);
  return match ? match[1].slice(0, 8).toLowerCase() : null;
}

function appContextCandidates(): unknown[] {
  try {
    const app = getAppContext() as
      { installContext?: unknown; installationAri?: unknown } | undefined;
    return [app?.installContext, app?.installationAri];
  } catch {
    return [];
  }
}

/**
 * Extracts a validated 8-char installation shortId from a Forge handler context, falling back to
 * `getAppContext()`. Returns `null` if no valid installation UUID/ARI is present.
 */
export function extractInstallationShortId(context?: unknown): string | null {
  const ctx =
    context && typeof context === 'object' ? (context as Record<string, unknown>) : undefined;
  const appCtx =
    ctx?.appContext && typeof ctx.appContext === 'object'
      ? (ctx.appContext as Record<string, unknown>)
      : undefined;

  const candidates: unknown[] = [
    ctx?.installContext,
    ctx?.installationAri,
    ctx?.installContextAri,
    appCtx?.installContext,
    appCtx?.installationAri,
    ...appContextCandidates(),
  ];

  for (const candidate of candidates) {
    const shortId = parseInstallationShortId(candidate);
    if (shortId) return shortId;
  }
  return null;
}

export function formatInstallationTag(shortId: string): string {
  return `[inst:${shortId}]`;
}

export function getCurrentLogTag(): string | undefined {
  return store.getStore();
}

/**
 * Idempotently wraps `console.log/info/warn/error/debug` to prepend `[inst:<shortId>]` from
 * AsyncLocalStorage. Re-checks each method on every call because the Forge runtime can replace
 * `console` methods after module load.
 */
export function ensureConsoleWrapped(): void {
  for (const method of CONSOLE_METHODS) {
    const current = console[method] as ConsoleFn | undefined;
    if (typeof current !== 'function' || current[WRAPPED]) continue;
    const orig = current;
    const wrapped: ConsoleFn = (...args: unknown[]) => {
      const tag = store.getStore();
      if (!tag) {
        orig.apply(console, args);
        return;
      }
      if (args.length > 0 && typeof args[0] === 'string') {
        if (args[0].startsWith('[inst:')) {
          orig.apply(console, args);
          return;
        }
        orig.apply(console, [`${tag} ${args[0]}`, ...args.slice(1)]);
        return;
      }
      orig.apply(console, [tag, ...args]);
    };
    wrapped[WRAPPED] = true;
    (console as Record<ConsoleMethod, ConsoleFn>)[method] = wrapped;
  }
}

/**
 * Runs `fn` inside an AsyncLocalStorage scope tagged with `[inst:<shortId>]` (when a valid
 * installation UUID/ARI is available), re-verifying the `console` wrapper on every entry.
 */
export function withLogContext<T>(context: unknown, fn: () => T): T {
  ensureConsoleWrapped();
  const shortId = extractInstallationShortId(context);
  return store.run(shortId ? formatInstallationTag(shortId) : undefined, fn);
}
