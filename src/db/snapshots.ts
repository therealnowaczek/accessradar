import { contentHash, factVersionHash, type FactKind, type StoredFact } from '../engine/facts';
import { ENGINE_VERSION } from '../engine/resolve';
import { mapLimit, singleFlight } from '../lib/budget';
import { purgeNotices } from './notices';
import { chunk, deleteBatched, exec, limitClause, num, placeholders, q } from './sql';

export type SnapshotStatus = 'queued' | 'running' | 'complete' | 'partial' | 'failed';
export const COMMITTED: SnapshotStatus[] = ['complete', 'partial'];

export interface CoverageEntry {
  area: string;
  target: string;
  status: 'unreadable' | 'skipped' | 'partial' | 'carried' | 'info' | 'impersonated';
  reason: string;
}

export interface Progress {
  step: string;
  batch: number;
  batches?: number;
  message?: string;
  counts?: Record<string, number>;
}

export interface SnapshotRow {
  seq: number;
  status: SnapshotStatus;
  trigger: string;
  collectorMode: string;
  engineVersion: string;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  progress: Progress | null;
  coverage: CoverageEntry[];
  stats: Record<string, number> | null;
  points: number;
  calls: number;
  contentHash: string | null;
  error: string | null;
}

const json = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

function toRow(r: Record<string, any>, withCoverage = true): SnapshotRow {
  return {
    seq: Number(r.seq),
    status: r.status,
    trigger: r.trigger_kind,
    collectorMode: r.collector_mode,
    engineVersion: r.engine_version,
    startedAt: Number(r.started_at),
    updatedAt: Number(r.updated_at),
    finishedAt: num(r.finished_at),
    progress: json(r.progress_json, null),
    coverage: withCoverage ? json(r.coverage_json, []) : [],
    stats: json(r.stats_json, null),
    points: Number(r.points ?? 0),
    calls: Number(r.calls ?? 0),
    contentHash: r.content_hash ?? null,
    error: r.error ?? null,
  };
}

const COLS =
  'seq, status, trigger_kind, collector_mode, engine_version, started_at, updated_at, finished_at, progress_json, stats_json, points, calls, content_hash, error';

/**
 * What started a snapshot. `scheduled` is reserved for the configured schedule (Settings): the
 * scheduler's "is it due?" check (collector/schedule.ts) reads the last `scheduled` start, so no
 * other code path may use it. `dev` marks development-only self-test snapshots.
 */
export type SnapshotTrigger = 'manual' | 'scheduled' | 'onboarding' | 'dev';

export async function createSnapshot(trigger: SnapshotTrigger): Promise<number> {
  const now = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await exec(
        `INSERT INTO snap (seq, status, trigger_kind, collector_mode, engine_version, started_at, updated_at, progress_json, points, calls)
         SELECT COALESCE(MAX(seq), 0) + 1, 'queued', ?, 'app', ?, ?, ?, ?, 0, 0 FROM snap`,
        trigger,
        ENGINE_VERSION,
        now,
        now,
        JSON.stringify({ step: 'QUEUED', batch: 0, message: 'Waiting for the collector' }),
      );
      const rows = await q<{ seq: number }>(
        'SELECT MAX(seq) AS seq FROM snap WHERE started_at = ?',
        now,
      );
      return Number(rows[0].seq);
    } catch (e) {
      if (attempt === 2) throw e;
    }
  }
  throw new Error('Could not create snapshot');
}

export async function getSnapshot(seq: number, withCoverage = true): Promise<SnapshotRow | null> {
  const rows = await q(`SELECT ${COLS}, coverage_json FROM snap WHERE seq = ?`, seq);
  return rows.length ? toRow(rows[0], withCoverage) : null;
}

export async function listSnapshots(limit = 200): Promise<SnapshotRow[]> {
  const rows = await q(`SELECT ${COLS} FROM snap ORDER BY seq DESC ${limitClause(limit)}`);
  return rows.map((r) => toRow(r, false));
}

export async function latestCommitted(): Promise<SnapshotRow | null> {
  const rows = await q(
    `SELECT ${COLS}, coverage_json FROM snap WHERE status IN ('complete', 'partial') ORDER BY seq DESC LIMIT 1`,
  );
  return rows.length ? toRow(rows[0]) : null;
}

/** Latest snapshot that finished without gaps; partial ones can drop paths and would raise false rechecks. */
export async function latestComplete(): Promise<SnapshotRow | null> {
  const rows = await q(
    `SELECT ${COLS} FROM snap WHERE status = 'complete' ORDER BY seq DESC LIMIT 1`,
  );
  return rows.length ? toRow(rows[0], false) : null;
}

export async function previousCommitted(seq: number): Promise<SnapshotRow | null> {
  const rows = await q(
    `SELECT ${COLS} FROM snap WHERE status IN ('complete', 'partial') AND seq < ? ORDER BY seq DESC LIMIT 1`,
    seq,
  );
  return rows.length ? toRow(rows[0], false) : null;
}

/** A snapshot that is queued/running and has shown progress in the last 2 hours. */
export async function activeSnapshot(): Promise<SnapshotRow | null> {
  const rows = await q(
    `SELECT ${COLS} FROM snap WHERE status IN ('queued', 'running') AND updated_at > ? ORDER BY seq DESC LIMIT 1`,
    Date.now() - 2 * 3600_000,
  );
  return rows.length ? toRow(rows[0], false) : null;
}

/** Marks queued/running snapshots without progress for 2 hours as failed. */
export async function failStale(): Promise<number> {
  return exec(
    `UPDATE snap SET status = 'failed', error = 'Stopped: no progress for 2 hours', finished_at = ? WHERE status IN ('queued', 'running') AND updated_at < ?`,
    Date.now(),
    Date.now() - 2 * 3600_000,
  );
}

export async function updateSnapshot(
  seq: number,
  patch: Partial<{
    status: SnapshotStatus;
    progress: Progress;
    coverage: CoverageEntry[];
    stats: Record<string, number>;
    finishedAt: number;
    contentHash: string;
    error: string | null;
    collectorMode: string;
  }>,
): Promise<void> {
  const sets: string[] = ['updated_at = ?'];
  const params: unknown[] = [Date.now()];
  const add = (col: string, v: unknown) => {
    sets.push(`${col} = ?`);
    params.push(v);
  };
  if (patch.status) add('status', patch.status);
  if (patch.progress) add('progress_json', JSON.stringify(patch.progress));
  if (patch.coverage) add('coverage_json', JSON.stringify(patch.coverage));
  if (patch.stats) add('stats_json', JSON.stringify(patch.stats));
  if (patch.finishedAt) add('finished_at', patch.finishedAt);
  if (patch.contentHash) add('content_hash', patch.contentHash);
  if (patch.error !== undefined) add('error', patch.error ? patch.error.slice(0, 500) : null);
  if (patch.collectorMode) add('collector_mode', patch.collectorMode);
  params.push(seq);
  await exec(`UPDATE snap SET ${sets.join(', ')} WHERE seq = ?`, ...params);
}

export async function addUsage(seq: number, points: number, calls: number): Promise<void> {
  if (!points && !calls) return;
  await exec(
    'UPDATE snap SET points = points + ?, calls = calls + ?, updated_at = ? WHERE seq = ?',
    points,
    calls,
    Date.now(),
    seq,
  );
}

// ---------- staging (facts observed by the running snapshot) ----------

export interface StageFact {
  kind: FactKind | 'coverage' | 'carry';
  fkey: string;
  attrs: unknown;
}

/** Idempotent: re-staging the same fact (queue redelivery) overwrites it. */
export async function stage(seq: number, facts: StageFact[]): Promise<void> {
  for (const part of chunk(facts, 150)) {
    if (!part.length) continue;
    await exec(
      `INSERT INTO stage (seq, kind, fkey, attrs) VALUES ${placeholders(part.length, 4)} ON DUPLICATE KEY UPDATE attrs = VALUES(attrs)`,
      ...part.flatMap((f) => [seq, f.kind, f.fkey.slice(0, 400), JSON.stringify(f.attrs ?? {})]),
    );
  }
}

export async function readStage<A = any>(
  seq: number,
  kind?: string,
): Promise<Array<{ kind: string; fkey: string; attrs: A }>> {
  const out: Array<{ kind: string; fkey: string; attrs: A }> = [];
  let after = '';
  let afterKind = '';
  for (;;) {
    const rows = kind
      ? await q<{ kind: string; fkey: string; attrs: string }>(
          'SELECT kind, fkey, attrs FROM stage WHERE seq = ? AND kind = ? AND fkey > ? ORDER BY fkey LIMIT 2000',
          seq,
          kind,
          after,
        )
      : await q<{ kind: string; fkey: string; attrs: string }>(
          'SELECT kind, fkey, attrs FROM stage WHERE seq = ? AND (kind > ? OR (kind = ? AND fkey > ?)) ORDER BY kind, fkey LIMIT 2000',
          seq,
          afterKind,
          afterKind,
          after,
        );
    for (const r of rows) out.push({ kind: r.kind, fkey: r.fkey, attrs: JSON.parse(r.attrs) as A });
    if (rows.length < 2000) return out;
    after = rows[rows.length - 1].fkey;
    afterKind = rows[rows.length - 1].kind;
  }
}

export async function clearStage(seq: number): Promise<void> {
  for (;;) {
    const n = await exec('DELETE FROM stage WHERE seq = ? LIMIT 5000', seq);
    if (n < 5000) return;
  }
}

// ---------- facts (SCD2 validity intervals) ----------

interface FactRow {
  id: number;
  kind: string;
  fkey: string;
  vhash: string;
  last_seen: number;
}

async function openFacts(prevSeq: number, seq: number): Promise<FactRow[]> {
  const out: FactRow[] = [];
  let after = 0;
  for (;;) {
    const rows = await q<FactRow>(
      'SELECT id, kind, fkey, vhash, last_seen FROM fact WHERE last_seen IN (?, ?) AND id > ? ORDER BY id LIMIT 3000',
      prevSeq,
      seq,
      after,
    );
    out.push(...rows.map((r) => ({ ...r, id: Number(r.id), last_seen: Number(r.last_seen) })));
    if (rows.length < 3000) return out;
    after = Number(rows[rows.length - 1].id);
  }
}

export interface MergeResult {
  extended: number;
  inserted: number;
  carried: number;
  facts: number;
}

/**
 * Merges the staged facts of snapshot `seq` into the fact table. Facts still present with the
 * same version extend their interval (last_seen = seq); new or changed facts open a new interval.
 * `carry` markers extend open facts by key prefix (e.g. members of a group that could not be read
 * this time). Safe to re-run: already-merged rows (last_seen = seq) are recognised.
 */
export async function mergeStage(
  seq: number,
  prevSeq: number | null,
  /** Already-read stage rows (FINALIZE has them in memory); avoids holding the stage twice. */
  stagedRows?: ReadonlyArray<{ kind: string; fkey: string; attrs: unknown }>,
): Promise<MergeResult> {
  const staged = stagedRows ?? (await readStage(seq));
  const carry: string[] = [];
  const open = prevSeq === null ? [] : await openFacts(prevSeq, seq);
  const byKey = new Map(open.map((r) => [`${r.kind}\u0000${r.fkey}`, r]));
  const toExtend: number[] = [];
  // Keep references, not serialized copies: attrs are stringified one insert chunk at a time.
  const toInsert: Array<{ kind: string; fkey: string; vhash: string; attrs: unknown }> = [];
  const present = new Set<string>();
  let factCount = 0;
  for (const f of staged) {
    if (f.kind === 'coverage') continue;
    if (f.kind === 'carry') {
      carry.push(f.fkey);
      continue;
    }
    factCount += 1;
    const vhash = factVersionHash(f.kind as FactKind, f.attrs);
    const k = `${f.kind}\u0000${f.fkey}`;
    present.add(k);
    const o = byKey.get(k);
    if (o && o.vhash === vhash) {
      if (o.last_seen !== seq) toExtend.push(o.id);
    } else toInsert.push({ kind: f.kind, fkey: f.fkey, vhash, attrs: f.attrs });
  }
  let carried = 0;
  if (carry.length)
    for (const o of open) {
      const k = `${o.kind}\u0000${o.fkey}`;
      if (present.has(k) || o.last_seen === seq) continue;
      if (carry.some((prefix) => `${o.kind}:${o.fkey}`.startsWith(prefix))) {
        toExtend.push(o.id);
        carried += 1;
      }
    }
  for (const ids of chunk(toExtend, 500))
    await exec(
      `UPDATE fact SET last_seen = ? WHERE id IN (${ids.map(() => '?').join(', ')})`,
      seq,
      ...ids,
    );
  for (const rows of chunk(toInsert, 100))
    await exec(
      `INSERT IGNORE INTO fact (kind, fkey, vhash, attrs, first_seen, last_seen) VALUES ${placeholders(rows.length, 6)}`,
      ...rows.flatMap((r) => [r.kind, r.fkey, r.vhash, JSON.stringify(r.attrs), seq, seq]),
    );
  invalidateFactCache();
  return {
    extended: toExtend.length - carried,
    inserted: toInsert.length,
    carried,
    facts: factCount + carried,
  };
}

// Snapshot facts are immutable once committed (except privacy pseudonymisation), so a short cache helps.
const cache = new Map<number, { at: number; facts: StoredFact<any>[] }>();
const CACHE_TTL_MS = 60_000;
const FACT_PAGE = 3000;
/** Parallel id-range readers per snapshot load (each pages sequentially inside its range). */
export const FACT_READ_CONCURRENCY = 4;
let cacheGeneration = 0;
const factFlight = singleFlight<string, StoredFact<any>[]>();

export function invalidateFactCache() {
  cache.clear();
  cacheGeneration += 1;
}

type FactDbRow = { id: number; kind: string; fkey: string; vhash: string; attrs: string };

/** Reads the facts valid at `seq` with ids in (lo, hi], page by page, in id order. */
async function readFactRange(seq: number, lo: number, hi: number): Promise<FactDbRow[]> {
  const out: FactDbRow[] = [];
  let after = lo;
  for (;;) {
    const rows = await q<FactDbRow>(
      `SELECT id, kind, fkey, vhash, attrs FROM fact WHERE first_seen <= ? AND last_seen >= ? AND id > ? AND id <= ? ORDER BY id LIMIT ${FACT_PAGE}`,
      seq,
      seq,
      after,
      hi,
    );
    out.push(...rows);
    if (rows.length < FACT_PAGE) return out;
    after = Number(rows[rows.length - 1].id);
  }
}

/** Splits (lo-1, hi] into at most `parts` contiguous id ranges. */
export function idRanges(lo: number, hi: number, parts: number): Array<[number, number]> {
  if (hi < lo) return [];
  const start = lo - 1;
  const n = Math.max(1, Math.min(parts, Math.ceil((hi - start) / FACT_PAGE)));
  const span = Math.ceil((hi - start) / n);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = start + i * span;
    const b = i === n - 1 ? hi : Math.min(hi, start + (i + 1) * span);
    if (b > a) out.push([a, b]);
  }
  return out;
}

async function readFacts(seq: number): Promise<StoredFact<any>[]> {
  const [bounds] = await q<{ lo: number | null; hi: number | null }>(
    'SELECT MIN(id) AS lo, MAX(id) AS hi FROM fact',
  );
  if (!bounds || bounds.lo === null || bounds.hi === null) return [];
  const ranges = idRanges(Number(bounds.lo), Number(bounds.hi), FACT_READ_CONCURRENCY);
  const parts = await mapLimit(ranges, FACT_READ_CONCURRENCY, ([a, b]) => readFactRange(seq, a, b));
  const out: StoredFact<any>[] = [];
  for (const rows of parts)
    for (const r of rows)
      out.push({
        kind: r.kind as FactKind,
        fkey: r.fkey,
        vhash: r.vhash,
        attrs: JSON.parse(r.attrs),
      });
  return out;
}

/**
 * All facts valid at `seq`. Cached briefly per container; concurrent callers (the UI fires several
 * views at once) share one in-flight load instead of each scanning the fact table.
 */
export async function loadFacts(seq: number): Promise<StoredFact<any>[]> {
  const hit = cache.get(seq);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.facts;
  const gen = cacheGeneration;
  return factFlight(`${gen}:${seq}`, async () => {
    const out = await readFacts(seq);
    if (gen === cacheGeneration) {
      if (cache.size > 3) cache.delete(cache.keys().next().value as number);
      cache.set(seq, { at: Date.now(), facts: out });
    }
    return out;
  });
}

/**
 * Content hash of snapshot `seq` from kind/fkey/vhash only, plus the number of facts hashed.
 *
 * This is THE content-hash definition: FINALIZE stores its result on the snapshot (the value the
 * review signature binds), and deep verify recomputes it with this same function. Rows are paged
 * by id (no collation involved) and sorted in JS by `contentHash`, so both sides hash the same
 * lines in the same order whatever the database collation or page size.
 */
export async function snapshotContentHash(seq: number): Promise<{ hash: string; rows: number }> {
  const lines: Array<{ kind: string; fkey: string; vhash: string }> = [];
  let after = 0;
  for (;;) {
    const rows = await q<{ id: number; kind: string; fkey: string; vhash: string }>(
      `SELECT id, kind, fkey, vhash FROM fact WHERE first_seen <= ? AND last_seen >= ? AND id > ? ORDER BY id LIMIT ${FACT_PAGE}`,
      seq,
      seq,
      after,
    );
    for (const r of rows) lines.push({ kind: r.kind, fkey: r.fkey, vhash: r.vhash });
    if (rows.length < FACT_PAGE) break;
    after = Number(rows[rows.length - 1].id);
  }
  return {
    hash: contentHash(lines as Array<Pick<StoredFact, 'kind' | 'fkey' | 'vhash'>>),
    rows: lines.length,
  };
}

/**
 * Content hash of snapshot `seq` (FINALIZE). FINALIZE used to load every fact with parsed attrs
 * just to hash three short columns, the largest memory spike of a collection run.
 */
export async function computeContentHash(seq: number): Promise<string> {
  invalidateFactCache();
  return (await snapshotContentHash(seq)).hash;
}

// ---------- retention ----------

/** Deletes snapshots older than the retention window that no review pins, then orphaned facts. */
export async function applyRetention(
  retentionDays: number,
): Promise<{ snapshots: number; facts: number; auditEvents: number; notices: number }> {
  const cutoff = Date.now() - retentionDays * 86400_000;
  // The audit log (and in-app notices) follow the snapshot retention setting.
  const [auditEvents, notices] = await Promise.all([purgeAudit(cutoff), purgeNotices(cutoff)]);
  const latest = await latestCommitted();
  const candidates = await q<{ seq: number }>(
    `SELECT seq FROM snap WHERE started_at < ? AND seq NOT IN (SELECT base_seq FROM review)
       AND seq NOT IN (SELECT compare_seq FROM review WHERE compare_seq IS NOT NULL)`,
    cutoff,
  );
  const drop = candidates.map((r) => Number(r.seq)).filter((s) => s !== latest?.seq);
  for (const ids of chunk(drop, 200))
    await exec(`DELETE FROM snap WHERE seq IN (${ids.map(() => '?').join(', ')})`, ...ids);
  // Facts are kept while any remaining snapshot falls inside their interval.
  const kept = (await q<{ seq: number }>('SELECT seq FROM snap ORDER BY seq')).map((r) =>
    Number(r.seq),
  );
  let facts = 0;
  if (!kept.length) return { snapshots: drop.length, facts, auditEvents, notices };
  // Every delete is batched (5000 rows, capped, with a time budget): lowering the retention can
  // orphan about a million rows at once, and one statement for all of them runs past the 10 s DML
  // limit. What a run leaves behind is found again by the next run (the predicates are idempotent).
  const budgetMs = 15_000;
  const started = Date.now();
  const left = () => Math.max(0, budgetMs - (Date.now() - started));
  facts += (
    await deleteBatched('DELETE FROM fact WHERE last_seen < ?', [kept[0]], { budgetMs: left() })
  ).rows;
  // Facts that lived only between two kept snapshots (inside a deleted gap) are orphaned too.
  for (let i = 0; i + 1 < kept.length && left() > 0; i++) {
    if (kept[i + 1] - kept[i] <= 1) continue;
    facts += (
      await deleteBatched(
        'DELETE FROM fact WHERE first_seen > ? AND last_seen < ?',
        [kept[i], kept[i + 1]],
        { budgetMs: left() },
      )
    ).rows;
  }
  for (const s of drop) {
    if (left() <= 0) break;
    await deleteBatched('DELETE FROM stage WHERE seq = ?', [s], { budgetMs: left() });
  }
  if (facts) invalidateFactCache();
  return { snapshots: drop.length, facts, auditEvents, notices };
}

/** Deletes audit events older than the cutoff (in bounded batches). */
export async function purgeAudit(cutoff: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < 50; i++) {
    const n = await exec('DELETE FROM audit_event WHERE at < ? LIMIT 5000', cutoff);
    total += n;
    if (n < 5000) break;
  }
  return total;
}
