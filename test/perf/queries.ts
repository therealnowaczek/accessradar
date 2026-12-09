/**
 * Every Forge SQL statement AccessRadar runs, for test/perf/run.py (local TiDB with the Forge SQL
 * limits: 16 MiB per query, 5 s per SELECT, 10 s per DML). Not part of `npm test`.
 *
 * Statements whose SQL lives in an exported constant or builder are imported, so a change in src/
 * is measured. The rest are copies of the statement in the file named in `src`: keep them in sync.
 *
 * Params: a string starting with `$` is filled in by run.py from the seeded data (`$seq` latest
 * committed snapshot, `$prev` the one before, `$running` the running snapshot, `$now` the reference
 * time in ms, `$r0lo`/`$r0hi` the first of the four fact id ranges of `readFacts`, ...).
 * `$name*N` expands to N values.
 *
 * `expect`: 'pass' must fit; the runner exits 1 when one regresses. 'known' documents a statement
 * that does not fit (the canary, and the "before" shape of a fixed statement, kept for the numbers).
 * `kind: 'dml'` runs inside a transaction that is rolled back, so the data set stays the same.
 * `db: 'canary'` runs against the LeakRadar canary tables (CANARY_DDL), not the AccessRadar schema.
 */
import { MIGRATIONS } from '../../src/db/migrations';

export interface PerfQuery {
  name: string;
  src: string;
  sql: string;
  params: unknown[];
  expect: 'pass' | 'known';
  kind?: 'select' | 'dml';
  db?: 'app' | 'canary';
  note?: string;
}

export const SCHEMA_DDL: ReadonlyArray<readonly [string, string]> = MIGRATIONS;

/** The two LeakRadar tables the 9 Dec 2026 production query reads (columns it needs, same indexes). */
export const CANARY_DDL: ReadonlyArray<readonly [string, string]> = [
  [
    'finding',
    `CREATE TABLE IF NOT EXISTS finding (
      finding_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      item_key VARCHAR(160) NOT NULL,
      product VARCHAR(16) NOT NULL,
      container_key VARCHAR(64) NOT NULL,
      sub_location VARCHAR(160),
      detector_id VARCHAR(48) NOT NULL,
      severity VARCHAR(12) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open',
      value_hmac CHAR(64) NOT NULL,
      INDEX idx_f_status (status, severity),
      INDEX idx_f_value (value_hmac)
    )`,
  ],
  [
    'suppression',
    `CREATE TABLE IF NOT EXISTS suppression (
      suppression_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      scope VARCHAR(24) NOT NULL,
      value_hmac CHAR(64),
      detector_id VARCHAR(48),
      container_key VARCHAR(64),
      item_key VARCHAR(160),
      sub_location VARCHAR(160),
      expires_at DATETIME(3) NOT NULL,
      undone_at DATETIME(3),
      INDEX idx_sup_value (value_hmac),
      INDEX idx_sup_expiry (expires_at, undone_at)
    )`,
  ],
];

const ph = (n: number) => new Array(n).fill('?').join(', ');
const rows = (n: number, cols: number) =>
  new Array(n).fill(`(${new Array(cols).fill('?').join(', ')})`).join(', ');
const SNAP_COLS =
  'seq, status, trigger_kind, collector_mode, engine_version, started_at, updated_at, finished_at, progress_json, stats_json, points, calls, content_hash, error';
const REVIEW_COLS =
  'id, name, scope_json, key_perms, base_seq, compare_seq, status, created_by, created_at, due_at, item_count, signed_by, signed_at, signer_tz, attestation, evidence_hash, engine_version, signature_version, coverage_hash, campaign_run_id, chain_seq, prev_review_hash';

const stageRows = (n: number) =>
  Array.from({ length: n }, (_, i) => [
    '$running',
    'group_member',
    `perf-group:perf-account-${i}`,
    '{"groupId":"perf-group","accountId":"perf"}',
  ]).flat();
const factRows = (n: number) =>
  Array.from({ length: n }, (_, i) => [
    'group_member',
    `perf-group:perf-account-${i}`,
    'abcdef0123456789',
    '{"groupId":"perf-group","accountId":"perf"}',
    '$running',
    '$running',
  ]).flat();

export const QUERIES: PerfQuery[] = [
  // ---------- canary ----------
  {
    name: 'CANARY LeakRadar coverage count, OR in correlated NOT EXISTS (failed in prod 9 Dec 2026)',
    src: 'leakradar src/findings/open.ts (before PR #122)',
    db: 'canary',
    sql: `SELECT f.product, f.severity, COUNT(*) AS n FROM finding f WHERE f.status IN ('open', 'confirmed') AND NOT EXISTS (
  SELECT 1 FROM suppression s WHERE s.undone_at IS NULL AND s.expires_at > ? AND (
    (s.scope = 'value' AND s.value_hmac = f.value_hmac)
    OR (s.scope = 'detector_container' AND s.detector_id = f.detector_id AND s.container_key = f.container_key)
    OR (s.scope = 'location' AND s.item_key = f.item_key AND s.detector_id = f.detector_id AND s.sub_location = f.sub_location))) GROUP BY f.product, f.severity`,
    params: ['2026-12-09 16:00:00.000'],
    expect: 'known',
    note: 'canary: must keep failing at 16 MiB. If it passes, the data set or the limits are wrong.',
  },

  // ---------- snapshots (src/db/snapshots.ts) ----------
  {
    name: 'createSnapshot INSERT ... SELECT MAX(seq) + 1',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: `INSERT INTO snap (seq, status, trigger_kind, collector_mode, engine_version, started_at, updated_at, progress_json, points, calls)
         SELECT COALESCE(MAX(seq), 0) + 1, 'queued', ?, 'app', ?, ?, ?, ?, 0, 0 FROM snap`,
    params: ['manual', '4.3.0', '$now', '$now', '{}'],
    expect: 'pass',
  },
  {
    name: 'createSnapshot read back seq',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT MAX(seq) AS seq FROM snap WHERE started_at = ?',
    params: ['$now'],
    expect: 'pass',
  },
  {
    name: 'getSnapshot with coverage',
    src: 'src/db/snapshots.ts',
    sql: `SELECT ${SNAP_COLS}, coverage_json FROM snap WHERE seq = ?`,
    params: ['$seq'],
    expect: 'pass',
  },
  {
    name: 'listSnapshots (200)',
    src: 'src/db/snapshots.ts',
    sql: `SELECT ${SNAP_COLS} FROM snap ORDER BY seq DESC LIMIT 200`,
    params: [],
    expect: 'pass',
  },
  {
    name: 'latestCommitted',
    src: 'src/db/snapshots.ts',
    sql: `SELECT ${SNAP_COLS}, coverage_json FROM snap WHERE status IN ('complete', 'partial') ORDER BY seq DESC LIMIT 1`,
    params: [],
    expect: 'pass',
  },
  {
    name: 'latestComplete',
    src: 'src/db/snapshots.ts',
    sql: `SELECT ${SNAP_COLS} FROM snap WHERE status = 'complete' ORDER BY seq DESC LIMIT 1`,
    params: [],
    expect: 'pass',
  },
  {
    name: 'previousCommitted',
    src: 'src/db/snapshots.ts',
    sql: `SELECT ${SNAP_COLS} FROM snap WHERE status IN ('complete', 'partial') AND seq < ? ORDER BY seq DESC LIMIT 1`,
    params: ['$seq'],
    expect: 'pass',
  },
  {
    name: 'activeSnapshot',
    src: 'src/db/snapshots.ts',
    sql: `SELECT ${SNAP_COLS} FROM snap WHERE status IN ('queued', 'running') AND updated_at > ? ORDER BY seq DESC LIMIT 1`,
    params: ['$now2h'],
    expect: 'pass',
  },
  {
    name: 'failStale UPDATE',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: `UPDATE snap SET status = 'failed', error = 'Stopped: no progress for 2 hours', finished_at = ? WHERE status IN ('queued', 'running') AND updated_at < ?`,
    params: ['$now', '$now2h'],
    expect: 'pass',
  },
  {
    name: 'addUsage UPDATE',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: 'UPDATE snap SET points = points + ?, calls = calls + ?, updated_at = ? WHERE seq = ?',
    params: [10, 2, '$now', '$running'],
    expect: 'pass',
  },
  {
    name: 'stage INSERT 150 rows ON DUPLICATE KEY UPDATE',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: `INSERT INTO stage (seq, kind, fkey, attrs) VALUES ${rows(150, 4)} ON DUPLICATE KEY UPDATE attrs = VALUES(attrs)`,
    params: stageRows(150),
    expect: 'pass',
  },
  {
    name: 'readStage by kind, first page (group_member)',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT kind, fkey, attrs FROM stage WHERE seq = ? AND kind = ? AND fkey > ? ORDER BY fkey LIMIT 2000',
    params: ['$running', 'group_member', ''],
    expect: 'pass',
  },
  {
    name: 'readStage all kinds, keyset page in the middle',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT kind, fkey, attrs FROM stage WHERE seq = ? AND (kind > ? OR (kind = ? AND fkey > ?)) ORDER BY kind, fkey LIMIT 2000',
    params: ['$running', 'group_member', 'group_member', '$stage_mid_fkey'],
    expect: 'pass',
  },
  {
    name: 'clearStage DELETE LIMIT 5000',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: 'DELETE FROM stage WHERE seq = ? LIMIT 5000',
    params: ['$running'],
    expect: 'pass',
  },
  {
    name: 'openFacts page (last_seen IN (prev, seq))',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT id, kind, fkey, vhash, last_seen FROM fact WHERE last_seen IN (?, ?) AND id > ? ORDER BY id LIMIT 3000',
    params: ['$seq', '$running', 0],
    expect: 'pass',
  },
  {
    name: 'openFacts last page',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT id, kind, fkey, vhash, last_seen FROM fact WHERE last_seen IN (?, ?) AND id > ? ORDER BY id LIMIT 3000',
    params: ['$seq', '$running', '$open_last_after'],
    expect: 'pass',
  },
  {
    name: 'mergeStage extend UPDATE 500 ids',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: `UPDATE fact SET last_seen = ? WHERE id IN (${ph(500)})`,
    params: ['$running', '$current_ids*500'],
    expect: 'pass',
  },
  {
    name: 'mergeStage INSERT IGNORE 100 facts',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: `INSERT IGNORE INTO fact (kind, fkey, vhash, attrs, first_seen, last_seen) VALUES ${rows(100, 6)}`,
    params: factRows(100),
    expect: 'pass',
  },
  {
    name: 'readFacts id bounds',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT MIN(id) AS lo, MAX(id) AS hi FROM fact',
    params: [],
    expect: 'pass',
  },
  {
    name: 'readFactRange first page, oldest id range (sparse)',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT id, kind, fkey, vhash, attrs FROM fact WHERE first_seen <= ? AND last_seen >= ? AND id > ? AND id <= ? ORDER BY id LIMIT 3000',
    params: ['$seq', '$seq', '$r0lo', '$r0hi'],
    expect: 'pass',
  },
  {
    name: 'readFactRange first page, newest id range (dense)',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT id, kind, fkey, vhash, attrs FROM fact WHERE first_seen <= ? AND last_seen >= ? AND id > ? AND id <= ? ORDER BY id LIMIT 3000',
    params: ['$seq', '$seq', '$r3lo', '$r3hi'],
    expect: 'pass',
  },
  {
    name: 'readFactRange old snapshot (seq 30), newest id range',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT id, kind, fkey, vhash, attrs FROM fact WHERE first_seen <= ? AND last_seen >= ? AND id > ? AND id <= ? ORDER BY id LIMIT 3000',
    params: [30, 30, '$r3lo', '$r3hi'],
    expect: 'pass',
    note: 'diff against an old snapshot: almost no row in the range matches',
  },
  {
    name: 'snapshotContentHash page',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT id, kind, fkey, vhash FROM fact WHERE first_seen <= ? AND last_seen >= ? AND id > ? ORDER BY id LIMIT 3000',
    params: ['$seq', '$seq', 0],
    expect: 'pass',
  },
  {
    name: 'applyRetention candidates (NOT IN reviews)',
    src: 'src/db/snapshots.ts',
    sql: `SELECT seq FROM snap WHERE started_at < ? AND seq NOT IN (SELECT base_seq FROM review)
       AND seq NOT IN (SELECT compare_seq FROM review WHERE compare_seq IS NOT NULL)`,
    params: ['$cutoff90'],
    expect: 'pass',
  },
  {
    name: 'applyRetention kept snapshots',
    src: 'src/db/snapshots.ts',
    sql: 'SELECT seq FROM snap ORDER BY seq',
    params: [],
    expect: 'pass',
  },
  {
    name: 'BEFORE applyRetention DELETE fact WHERE last_seen < ? (unbounded, retention cut to 90 days)',
    src: 'src/db/snapshots.ts (before)',
    kind: 'dml',
    sql: 'DELETE FROM fact WHERE last_seen < ?',
    params: ['$keep90'],
    expect: 'known',
    note: 'one statement deletes every closed row before the first kept snapshot',
  },
  {
    name: 'BEFORE applyRetention DELETE fact gap (unbounded)',
    src: 'src/db/snapshots.ts (before)',
    kind: 'dml',
    sql: 'DELETE FROM fact WHERE first_seen > ? AND last_seen < ?',
    params: [20, '$keep90'],
    expect: 'known',
  },
  {
    name: 'BEFORE applyRetention DELETE stage of a dropped snapshot (unbounded)',
    src: 'src/db/snapshots.ts (before)',
    kind: 'dml',
    sql: 'DELETE FROM stage WHERE seq = ?',
    params: ['$running'],
    expect: 'known',
  },
  {
    name: 'purgeAudit DELETE LIMIT 5000',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: 'DELETE FROM audit_event WHERE at < ? LIMIT 5000',
    params: ['$cutoff90'],
    expect: 'pass',
  },

  // ---------- reviews (src/db/reviews.ts) ----------
  {
    name: 'listReviews (200)',
    src: 'src/db/reviews.ts',
    sql: `SELECT ${REVIEW_COLS} FROM review ORDER BY created_at DESC LIMIT 200`,
    params: [],
    expect: 'pass',
  },
  {
    name: 'BEFORE listReviews decided/flagged counts over every review_item',
    src: 'src/db/reviews.ts (before)',
    sql: `SELECT review_id, SUM(CASE WHEN decision IS NOT NULL THEN 1 ELSE 0 END) AS decided,
            SUM(CASE WHEN decision = 'revoke' THEN 1 ELSE 0 END) AS flagged
       FROM review_item GROUP BY review_id`,
    params: [],
    expect: 'known',
  },
  {
    name: 'getReview',
    src: 'src/db/reviews.ts',
    sql: `SELECT ${REVIEW_COLS} FROM review WHERE id = ?`,
    params: ['$review_open'],
    expect: 'pass',
  },
  {
    name: 'getItems page',
    src: 'src/db/reviews.ts',
    sql: 'SELECT * FROM review_item WHERE review_id = ? AND idx > ? ORDER BY idx LIMIT 2000',
    params: ['$review_open', -1],
    expect: 'pass',
  },
  {
    name: 'insertReview items INSERT 100 rows',
    src: 'src/db/reviews.ts',
    kind: 'dml',
    sql: `INSERT INTO review_item (review_id, idx, item_key, subject_type, subject_id, project_id, group_id, permissions, reasons, path_codes, change_kind, risk, decision, note, expires_at, decided_by, decided_at) VALUES ${rows(100, 17)}`,
    params: Array.from({ length: 100 }, (_, i) => [
      'perf-review',
      i,
      `user:a:${i}`,
      'user',
      'a',
      '1',
      null,
      '[]',
      '[]',
      'R',
      null,
      1,
      null,
      null,
      null,
      null,
      null,
    ]).flat(),
    expect: 'pass',
  },
  {
    name: 'decide UPDATE 100 items',
    src: 'src/db/reviews.ts',
    kind: 'dml',
    sql: `UPDATE review_item SET decision = ?, expires_at = ?, decided_by = ?, decided_at = ?
             WHERE review_id = ? AND idx IN (${ph(100)})
               AND review_id IN (SELECT id FROM review WHERE status <> 'signed')`,
    params: [
      'keep',
      null,
      'acc',
      '$now',
      '$review_open',
      ...Array.from({ length: 100 }, (_, i) => i),
    ],
    expect: 'pass',
  },
  {
    name: 'setAck UPDATE',
    src: 'src/db/reviews.ts',
    kind: 'dml',
    sql: `UPDATE review_item SET ack_fp = ? WHERE review_id = ? AND idx = ?
         AND review_id IN (SELECT id FROM review WHERE status <> 'signed')`,
    params: ['fp', '$review_open', 1],
    expect: 'pass',
  },
  {
    name: 'dev simulate: first decided idx',
    src: 'src/db/reviews.ts',
    sql: "SELECT MIN(idx) AS idx FROM review_item WHERE review_id = ? AND decision IS NOT NULL AND (change_kind IS NULL OR change_kind <> 'removed')",
    params: ['$review_open'],
    expect: 'pass',
  },
  {
    name: 'chain tip',
    src: 'src/db/reviews.ts',
    sql: `SELECT chain_seq, evidence_hash FROM review WHERE status = 'signed' AND chain_seq IS NOT NULL ORDER BY chain_seq DESC LIMIT 1`,
    params: [],
    expect: 'pass',
  },
  {
    name: 'chain verify (every signed review)',
    src: 'src/db/reviews.ts',
    sql: `SELECT id, chain_seq, evidence_hash, prev_review_hash FROM review WHERE status = 'signed' AND chain_seq IS NOT NULL ORDER BY chain_seq ASC`,
    params: [],
    expect: 'pass',
  },
  {
    name: 'BEFORE deleteReview DELETE review_item (unbounded)',
    src: 'src/db/reviews.ts (before)',
    kind: 'dml',
    sql: 'DELETE FROM review_item WHERE review_id = ?',
    params: ['$review_open'],
    expect: 'known',
  },
  {
    name: 'privacy: review actors',
    src: 'src/db/reviews.ts',
    sql: 'SELECT created_by, signed_by FROM review',
    params: [],
    expect: 'pass',
  },
  {
    name: 'privacy: DISTINCT subject_id from review_item',
    src: 'src/db/reviews.ts',
    sql: "SELECT DISTINCT subject_id FROM review_item WHERE subject_type = 'user'",
    params: [],
    expect: 'pass',
  },
  {
    name: 'privacy: DISTINCT decided_by from review_item',
    src: 'src/db/reviews.ts',
    sql: 'SELECT DISTINCT decided_by FROM review_item WHERE decided_by IS NOT NULL',
    params: [],
    expect: 'pass',
  },
  {
    name: 'privacy: DISTINCT audit actors',
    src: 'src/db/reviews.ts, src/privacy.ts',
    sql: "SELECT DISTINCT actor FROM audit_event WHERE actor <> 'system'",
    params: [],
    expect: 'pass',
  },

  // ---------- exceptions (src/db/exceptions.ts) ----------
  {
    name: 'listExceptions total',
    src: 'src/db/exceptions.ts',
    sql: 'SELECT COUNT(*) AS n FROM access_exception WHERE status = ?',
    params: ['active'],
    expect: 'pass',
  },
  {
    name: 'listExceptions deep page (OFFSET 9800)',
    src: 'src/db/exceptions.ts',
    sql: 'SELECT * FROM access_exception ORDER BY expires_at ASC LIMIT 200 OFFSET 9800',
    params: [],
    expect: 'pass',
  },
  {
    name: 'activeExceptionsForKeys (100 keys)',
    src: 'src/db/exceptions.ts',
    sql: `SELECT * FROM access_exception WHERE item_key IN (${ph(100)}) AND status IN ('active', 'expired')`,
    params: ['$exception_keys*100'],
    expect: 'pass',
  },
  {
    name: 'expireExceptions UPDATE',
    src: 'src/db/exceptions.ts',
    kind: 'dml',
    sql: `UPDATE access_exception SET status = 'expired', closed_at = ?, closed_reason = 'expired' WHERE status = 'active' AND expires_at < ?`,
    params: ['$now', '$now'],
    expect: 'pass',
  },

  // ---------- notices (src/db/notices.ts) ----------
  {
    name: 'listNotices total',
    src: 'src/db/notices.ts',
    sql: 'SELECT COUNT(*) AS n FROM notice WHERE audience = ? AND dismissed_at IS NULL',
    params: ['admin'],
    expect: 'pass',
  },
  {
    name: 'listNotices page',
    src: 'src/db/notices.ts',
    sql: 'SELECT * FROM notice WHERE audience = ? AND dismissed_at IS NULL ORDER BY created_at DESC LIMIT 50 OFFSET 0',
    params: ['admin'],
    expect: 'pass',
  },
  {
    name: 'listNotices all, deep page',
    src: 'src/db/notices.ts',
    sql: 'SELECT * FROM notice ORDER BY created_at DESC LIMIT 200 OFFSET 20000',
    params: [],
    expect: 'pass',
  },
  {
    name: 'countUndismissed for a user',
    src: 'src/db/notices.ts',
    sql: 'SELECT COUNT(*) AS n FROM notice WHERE audience = ? AND dismissed_at IS NULL AND account_id = ? AND kind LIKE ?',
    params: ['user', '$account', 'alert.%'],
    expect: 'pass',
  },
  {
    name: 'purgeNotices DELETE LIMIT 5000',
    src: 'src/db/notices.ts',
    kind: 'dml',
    sql: 'DELETE FROM notice WHERE created_at < ? LIMIT 5000',
    params: ['$cutoff90'],
    expect: 'pass',
  },

  // ---------- remediation (src/db/remediation.ts) ----------
  {
    name: 'openRemediations',
    src: 'src/db/remediation.ts',
    sql: `SELECT * FROM remediation WHERE status IN ('pending', 'still_present', 'inconclusive') AND (checked_seq IS NULL OR checked_seq < ?) ORDER BY created_at LIMIT 2000`,
    params: ['$seq'],
    expect: 'pass',
  },
  {
    name: 'remediation summary',
    src: 'src/db/remediation.ts',
    sql: 'SELECT status, COUNT(*) AS n FROM remediation GROUP BY status',
    params: [],
    expect: 'pass',
  },
  {
    name: 'remediation for a review',
    src: 'src/db/remediation.ts',
    sql: 'SELECT * FROM remediation WHERE review_id = ? ORDER BY idx',
    params: ['$review_open'],
    expect: 'pass',
  },

  // ---------- campaigns (src/db/campaigns.ts, src/collector/campaignRun.ts) ----------
  {
    name: 'listCampaigns',
    src: 'src/db/campaigns.ts',
    sql: "SELECT * FROM campaign WHERE status != 'deleted' ORDER BY updated_at DESC LIMIT 200",
    params: [],
    expect: 'pass',
  },
  {
    name: 'nextCampaignRun',
    src: 'src/db/campaigns.ts',
    sql: "SELECT MIN(next_run_at) AS n FROM campaign WHERE status = 'active' AND next_run_at IS NOT NULL",
    params: [],
    expect: 'pass',
  },
  {
    name: 'campaign runs (all)',
    src: 'src/db/campaigns.ts',
    sql: 'SELECT id, campaign_id FROM campaign_run',
    params: [],
    expect: 'pass',
  },
  {
    name: 'open assignment for a project',
    src: 'src/db/campaigns.ts',
    sql: `SELECT a.* FROM review_assignment a JOIN review r ON r.id = a.review_id WHERE a.project_id = ? AND a.status = 'open' ORDER BY a.due_at ASC LIMIT 1`,
    params: ['$project'],
    expect: 'pass',
  },
  {
    name: 'assignments of a campaign run',
    src: 'src/db/campaigns.ts',
    sql: `SELECT a.* FROM review_assignment a INNER JOIN review r ON r.id = a.review_id WHERE r.campaign_run_id = ? ORDER BY a.project_id`,
    params: ['$run'],
    expect: 'pass',
  },
  {
    name: 'open assignments count',
    src: 'src/collector/campaignRun.ts',
    sql: "SELECT COUNT(*) AS n FROM review_assignment WHERE status = 'open'",
    params: [],
    expect: 'pass',
  },
  {
    name: 'runReminders join',
    src: 'src/collector/campaignRun.ts',
    sql: `SELECT a.review_id, a.project_id, a.assignee, a.due_at, a.last_reminder_at, a.reminder_count, a.status,
            c.reminder_days, c.name AS campaign_name
     FROM review_assignment a
     INNER JOIN review r ON r.id = a.review_id
     INNER JOIN campaign_run cr ON cr.id = r.campaign_run_id
     INNER JOIN campaign c ON c.id = cr.campaign_id
     WHERE a.status = 'open'
     LIMIT 200`,
    params: [],
    expect: 'pass',
  },

  // ---------- audit, settings, collector gate ----------
  {
    name: 'listAudit (1000)',
    src: 'src/db/audit.ts',
    sql: 'SELECT id, at, actor, action, target, detail FROM audit_event ORDER BY id DESC LIMIT 1000',
    params: [],
    expect: 'pass',
  },
  {
    name: 'kv get',
    src: 'src/db/settings.ts',
    sql: 'SELECT v FROM kv WHERE k = ?',
    params: ['settings'],
    expect: 'pass',
  },
  {
    name: 'last scheduled start',
    src: 'src/collector/gate.ts, src/collector/run.ts',
    sql: "SELECT MAX(started_at) AS started_at FROM snap WHERE trigger_kind = 'scheduled'",
    params: [],
    expect: 'pass',
  },
  {
    name: 'running snapshot',
    src: 'src/collector/gate.ts',
    sql: "SELECT updated_at FROM snap WHERE status IN ('queued', 'running') ORDER BY seq DESC LIMIT 1",
    params: [],
    expect: 'pass',
  },
  {
    name: 'job_step get',
    src: 'src/collector/run.ts',
    sql: 'SELECT status, attempts FROM job_step WHERE snapshot_id = ? AND step = ? AND batch = ?',
    params: ['300', 'MEMBERS', 2],
    expect: 'pass',
  },
  {
    name: 'rate_usage get',
    src: 'src/collector/run.ts',
    sql: 'SELECT points, calls FROM rate_usage WHERE hour_utc = ?',
    params: [1],
    expect: 'pass',
  },

  // ---------- privacy (src/privacy.ts) ----------
  {
    name: 'privacy: last snapshot per person',
    src: 'src/privacy.ts',
    sql: "SELECT fkey, MAX(last_seen) AS last_seen FROM fact WHERE kind = 'person' GROUP BY fkey",
    params: [],
    expect: 'pass',
  },
  {
    name: 'privacy: snapshot times',
    src: 'src/privacy.ts',
    sql: 'SELECT seq, started_at FROM snap',
    params: [],
    expect: 'pass',
  },
  {
    name: 'privacy: reported accounts',
    src: 'src/privacy.ts',
    sql: 'SELECT account_id, last_reported, closed_at FROM privacy_account',
    params: [],
    expect: 'pass',
  },
  {
    name: 'pseudonymize: person facts (100 accounts)',
    src: 'src/privacy.ts',
    sql: `SELECT id, fkey, attrs FROM fact WHERE kind = 'person' AND fkey IN (${ph(100)})`,
    params: ['$accounts*100'],
    expect: 'pass',
  },
  {
    name: 'BEFORE pseudonymize: UPDATE stage person without seq (full stage scan per account)',
    src: 'src/privacy.ts (before)',
    kind: 'dml',
    sql: "UPDATE stage SET attrs = ? WHERE kind = 'person' AND fkey = ?",
    params: ['{"displayName":"Former user"}', '$account'],
    expect: 'known',
  },

  // ---------- after the fixes (same statements as in src/, batched or narrowed) ----------
  {
    name: 'AFTER applyRetention DELETE fact WHERE last_seen < ? LIMIT 5000',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: 'DELETE FROM fact WHERE last_seen < ? LIMIT 5000',
    params: ['$keep90'],
    expect: 'pass',
  },
  {
    name: 'AFTER applyRetention DELETE fact gap LIMIT 5000',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: 'DELETE FROM fact WHERE first_seen > ? AND last_seen < ? LIMIT 5000',
    params: [20, '$keep90'],
    expect: 'pass',
  },
  {
    name: 'AFTER applyRetention DELETE stage of a dropped snapshot LIMIT 5000',
    src: 'src/db/snapshots.ts',
    kind: 'dml',
    sql: 'DELETE FROM stage WHERE seq = ? LIMIT 5000',
    params: ['$running'],
    expect: 'pass',
  },
  {
    name: 'AFTER listReviews decided/flagged counts for the 200 listed reviews',
    src: 'src/db/reviews.ts',
    sql: `SELECT review_id, SUM(CASE WHEN decision IS NOT NULL THEN 1 ELSE 0 END) AS decided,
            SUM(CASE WHEN decision = 'revoke' THEN 1 ELSE 0 END) AS flagged
       FROM review_item WHERE review_id IN (${ph(200)}) GROUP BY review_id`,
    params: ['$review_ids*200'],
    expect: 'pass',
  },
  {
    name: 'AFTER deleteDraftReview DELETE review_item LIMIT 5000',
    src: 'src/db/reviews.ts',
    kind: 'dml',
    sql: 'DELETE FROM review_item WHERE review_id = ? LIMIT 5000',
    params: ['$review_open'],
    expect: 'pass',
  },
  {
    name: 'AFTER pseudonymize: UPDATE stage by primary key (seq, kind, fkey)',
    src: 'src/privacy.ts',
    kind: 'dml',
    sql: "UPDATE stage SET attrs = ? WHERE seq = ? AND kind = 'person' AND fkey = ?",
    params: ['{"displayName":"Former user"}', '$running', '$account'],
    expect: 'pass',
  },
];
