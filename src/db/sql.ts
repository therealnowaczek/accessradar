import { sql } from '@forge/sql';
import { noteSqlRequest } from './sqlCount';

/** Parameterised query helpers. SQL is only ever built with bound parameters. */
export async function q<T = Record<string, any>>(
  query: string,
  ...params: unknown[]
): Promise<T[]> {
  const started = Date.now();
  try {
    const res = await sql
      .prepare<T>(query)
      .bindParams(...params)
      .execute();
    return (res.rows as T[]) ?? [];
  } finally {
    noteSqlRequest(1, Date.now() - started);
  }
}

export async function exec(query: string, ...params: unknown[]): Promise<number> {
  const started = Date.now();
  try {
    const res = await sql
      .prepare<any>(query)
      .bindParams(...params)
      .execute();
    return Number((res.rows as { affectedRows?: number })?.affectedRows ?? 0);
  } finally {
    noteSqlRequest(1, Date.now() - started);
  }
}

/** "(?, ?, ?), (?, ?, ?)" for multi-row inserts. */
export function placeholders(rows: number, cols: number): string {
  const one = `(${new Array(cols).fill('?').join(', ')})`;
  return new Array(rows).fill(one).join(', ');
}

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export const num = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

/**
 * LIMIT cannot be a bound parameter in Forge SQL prepared statements; clamp to a safe integer literal.
 * The result is at most `max` (default 1000): a caller that pages must compare the page length with
 * the clamped value, never with the requested one (deep verify once asked for 3000, got 1000 and
 * stopped after the first page).
 */
export function limitClause(limit: number, max = 1000): string {
  const n = Math.max(1, Math.min(max, Math.floor(Number(limit)) || 1));
  return `LIMIT ${n}`;
}

/** Rows per DELETE in `deleteBatched`: one batch stays far inside the 10 s DML limit. */
export const DELETE_BATCH = 5000;

/**
 * Runs `DELETE ... LIMIT n` until a batch comes back short, the batch cap is reached or the
 * time budget is used up. `query` has no LIMIT: it is appended here. Returns the rows deleted and
 * whether more may remain (the caller can leave them for the next run; every caller is idempotent).
 */
export async function deleteBatched(
  query: string,
  params: unknown[],
  opts: { batch?: number; maxBatches?: number; budgetMs?: number } = {},
): Promise<{ rows: number; more: boolean }> {
  const batch = Math.max(1, Math.min(DELETE_BATCH, Math.floor(opts.batch ?? DELETE_BATCH)));
  const maxBatches = opts.maxBatches ?? 100;
  const deadline = Date.now() + (opts.budgetMs ?? 15_000);
  let rows = 0;
  for (let i = 0; i < maxBatches; i++) {
    const n = await exec(`${query} LIMIT ${batch}`, ...params);
    rows += n;
    if (n < batch) return { rows, more: false };
    if (Date.now() > deadline) return { rows, more: true };
  }
  return { rows, more: true };
}
