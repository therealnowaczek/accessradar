#!/usr/bin/env python3
"""
Runs every statement in queries.ts against a local TiDB under the Forge SQL limits.

  1. Start a local TiDB (no cluster needed):  tiup install tidb:v8.5.1, then
     tidb-server -store unistore -path /tmp/ar-tidb -P 4031 -status 10131
  2. python3 -m venv venv && venv/bin/pip install pymysql
  3. venv/bin/python test/perf/run.py --port 4031 --seed        (seed once, about 10 minutes)
     venv/bin/python test/perf/run.py --port 4031               (rerun on the same data)

Limits (developer.atlassian.com/platform/forge/limits-sql): 16 MiB per query, SELECT 5 s,
DML 10 s, response 4 MiB. Temp-storage spill is off, as on Forge. For every statement the runner
bisects the smallest memory quota (1 to 1024 MiB) under which it still runs, so a pass also shows
its headroom and a fail shows how far over the limit it is. DML runs in a transaction that is
rolled back. Exit status 1 only when a statement marked `expect: 'pass'` fails.
Local TiDB (unistore) counts memory a little differently from Forge: read the numbers as a ranking
and a regression check, and confirm on a real install after a deploy.
"""
import argparse, json, subprocess, sys, time
import pymysql

MiB = 1048576
QUOTA = 16 * MiB
SELECT_MS = 5000
DML_MS = 10000
RESPONSE_BYTES = 4 * MiB
HERE = __file__.rsplit('/', 1)[0]
REPO = HERE.rsplit('/test/perf', 1)[0]
NOW = 1796832000000  # 2026-12-09 16:00 UTC, the seed's reference time
DAY = 86400000


def connect(port, db=None):
    return pymysql.connect(host='127.0.0.1', port=port, user='root', database=db, autocommit=True)


def to_mysql(sql):
    return sql.replace('%', '%%').replace('?', '%s')


def tokens(cur, canary_cur):
    t = {'now': NOW, 'now2h': NOW - 2 * 3600000, 'cutoff90': NOW - 90 * DAY}
    cur.execute("SELECT MAX(seq) FROM snap WHERE status IN ('complete', 'partial')"); t['seq'] = cur.fetchone()[0]
    cur.execute('SELECT MAX(seq) FROM snap'); t['running'] = cur.fetchone()[0]
    t['prev'] = t['seq'] - 1
    cur.execute('SELECT MIN(seq) FROM snap WHERE started_at >= %s', (t['cutoff90'],)); t['keep90'] = cur.fetchone()[0]
    cur.execute('SELECT MIN(id), MAX(id) FROM fact'); lo, hi = cur.fetchone()
    start, n = lo - 1, 4
    span = -(-(hi - start) // n)
    for i in range(n):
        t[f'r{i}lo'] = start + i * span
        t[f'r{i}hi'] = hi if i == n - 1 else min(hi, start + (i + 1) * span)
    cur.execute('SELECT fkey FROM stage WHERE seq = %s AND kind = %s ORDER BY fkey LIMIT 1 OFFSET 1000', (t['running'], 'group_member')); t['stage_mid_fkey'] = (cur.fetchone() or [''])[0]
    cur.execute('SELECT id FROM fact WHERE last_seen IN (%s, %s) ORDER BY id DESC LIMIT 1 OFFSET 1500', (t['seq'], t['running'])); t['open_last_after'] = (cur.fetchone() or [0])[0]
    cur.execute('SELECT id FROM fact WHERE last_seen = %s ORDER BY id LIMIT 500', (t['seq'],)); t['current_ids'] = [r[0] for r in cur.fetchall()]
    cur.execute("SELECT r.id FROM review r JOIN review_item i ON i.review_id = r.id WHERE r.status <> 'signed' GROUP BY r.id ORDER BY COUNT(*) DESC LIMIT 1"); t['review_open'] = cur.fetchone()[0]
    cur.execute('SELECT item_key FROM access_exception LIMIT 100'); t['exception_keys'] = [r[0] for r in cur.fetchall()]
    cur.execute("SELECT fkey FROM fact WHERE kind = 'person' GROUP BY fkey LIMIT 100"); t['accounts'] = [r[0] for r in cur.fetchall()]
    t['account'] = t['accounts'][0]
    cur.execute('SELECT project_id FROM review_assignment LIMIT 1'); t['project'] = cur.fetchone()[0]
    cur.execute('SELECT campaign_run_id FROM review WHERE campaign_run_id IS NOT NULL LIMIT 1'); t['run'] = cur.fetchone()[0]
    cur.execute('SELECT id FROM review ORDER BY created_at DESC LIMIT 200'); t['review_ids'] = [r[0] for r in cur.fetchall()]
    return t


def bind(params, t):
    out = []
    for p in params:
        if isinstance(p, str) and p.startswith('$'):
            name, _, n = p[1:].partition('*')
            v = t[name]
            if n:
                v = list(v)[: int(n)]
                if len(v) < int(n):
                    v = v + [v[-1]] * (int(n) - len(v))
                out.extend(v)
            else:
                out.append(v)
        else:
            out.append(p)
    return out


def size_of(rows):
    return sum(len(str(v)) for r in rows for v in r)


def attempt(cur, q, params, quota, limit_ms):
    """(ok, ms, bytes, error). DML is rolled back."""
    cur.execute(f'SET tidb_mem_quota_query = {quota}')
    cur.execute(f'SET max_execution_time = {limit_ms}')
    dml = q.get('kind') == 'dml'
    t = time.time()
    try:
        if dml:
            cur.execute('BEGIN')
        cur.execute(to_mysql(q['sql']), params)
        rows = cur.fetchall() if not dml else ()
        ms = int((time.time() - t) * 1000)
        return True, ms, size_of(rows), ''
    except Exception as e:  # noqa: BLE001
        return False, int((time.time() - t) * 1000), 0, str(e)[:120]
    finally:
        if dml:
            try:
                cur.execute('ROLLBACK')
            except Exception:  # noqa: BLE001
                pass


def min_quota(cur, q, params):
    """Smallest quota in MiB (bisection, 0.25 MiB steps) under which the statement runs, ignoring time."""
    lo, hi = 0.25, 1024.0
    ok, *_ = attempt(cur, q, params, int(hi * MiB), 120000)
    if not ok:
        return None
    while hi - lo > 0.25:
        mid = (lo + hi) / 2
        ok, *_ = attempt(cur, q, params, int(mid * MiB), 120000)
        if ok:
            hi = mid
        else:
            lo = mid
    return hi


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=4031)
    ap.add_argument('--db', default='ar_perf')
    ap.add_argument('--seed', action='store_true', help='drop, create and fill the databases first')
    ap.add_argument('--scale', type=float, default=1.0)
    ap.add_argument('--snaps', type=int, default=395)
    ap.add_argument('--only', help='run statements whose name contains this text')
    ap.add_argument('--json', help='write the results to this file')
    ap.add_argument('--no-bisect', action='store_true')
    args = ap.parse_args()

    dump = json.loads(subprocess.check_output(['npx', 'tsx', 'test/perf/dump.ts'], cwd=REPO, text=True))
    root = connect(args.port)
    rc = root.cursor()
    rc.execute('SET GLOBAL tidb_enable_tmp_storage_on_oom = OFF')
    if args.seed:
        for db, ddl in ((args.db, dump['ddl']), (f'{args.db}_canary', dump['canaryDdl'])):
            rc.execute(f'DROP DATABASE IF EXISTS {db}')
            rc.execute(f'CREATE DATABASE {db}')
            cur = connect(args.port, db).cursor()
            for _name, stmt in ddl:
                cur.execute(stmt)
        subprocess.check_call([sys.executable, f'{HERE}/seed.py', str(args.port), args.db, str(args.scale), str(args.snaps)])
    app = connect(args.port, args.db).cursor()
    canary = connect(args.port, f'{args.db}_canary').cursor()
    t = tokens(app, canary)

    failed, improved, results = [], [], []
    for q in dump['queries']:
        if args.only and args.only not in q['name']:
            continue
        cur = canary if q.get('db') == 'canary' else app
        params = bind(q['params'], t)
        dml = q.get('kind') == 'dml'
        limit = DML_MS if dml else SELECT_MS
        ok, ms, nbytes, err = attempt(cur, q, params, QUOTA, limit if not dml else 0)
        if ok and dml and ms > DML_MS:
            ok, err = False, f'DML took {ms} ms (> {DML_MS} ms)'
        if ok and nbytes > RESPONSE_BYTES:
            ok, err = False, f'response ~{nbytes // 1024} KiB (> 4 MiB)'
        need = None if args.no_bisect else min_quota(cur, q, params)
        status = 'PASS' if ok else 'FAIL'
        if q['expect'] == 'pass' and not ok:
            failed.append(q['name'])
            status = 'FAIL!'
        if q['expect'] == 'known' and ok:
            improved.append(q['name'])
        results.append({'name': q['name'], 'src': q['src'], 'status': status, 'ms': ms, 'min_mib': need, 'bytes': nbytes, 'error': err, 'note': q.get('note', '')})
        print(f"{status:6} {ms:>6} ms  {('>1024' if need is None else f'{need:g}') if not args.no_bisect else '-':>7} MiB  {q['name']}" + (f'   [{err}]' if err else ''), flush=True)
    if args.json:
        with open(args.json, 'w') as f:
            json.dump({'tokens': {k: v for k, v in t.items() if not isinstance(v, list)}, 'results': results}, f, indent=1)
    if improved:
        print('\nNow passing but marked known (update queries.ts):', *improved, sep='\n  ')
    if failed:
        print('\nREGRESSION, must fit 16 MiB, 5 s per SELECT, 10 s per DML, 4 MiB response:', *failed, sep='\n  ')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
