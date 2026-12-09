"""Synthetic AccessRadar data for test/perf/run.py. Local TiDB only, never a Forge install.

Usage: seed.py PORT DB SCALE   (SCALE 1.0 = the default data set described in README.md)

Model (SCALE 1.0): a 10,000-user Jira site with 800 projects, 600 groups, 120 permission
schemes, 6 project roles, daily snapshots for 395 days (the default retention) and 2% of the
access facts changing per snapshot (SCD2: every change closes one row and opens another).
About 150k facts are valid in the latest snapshot and 1.3M fact rows are stored in total.
Reviews: 1,500 reviews (quarterly per-project campaigns plus ad-hoc site reviews), 450k items.
"""
import hashlib, json, random, sys, uuid
import pymysql

PORT = int(sys.argv[1]); DB = sys.argv[2]; SCALE = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
random.seed(11)
c = pymysql.connect(host='127.0.0.1', port=PORT, user='root', database=DB, autocommit=True)
cur = c.cursor()
S = lambda n: max(1, int(n * SCALE))

USERS, PROJECTS, GROUPS, SCHEMES, ROLES = S(10000), S(800), S(600), S(120), 6
SNAPS = int(sys.argv[4]) if len(sys.argv) > 4 else 395
CHURN = 0.02
DAY = 86400_000
NOW = 1796832000000  # 2026-12-09 16:00 UTC, the reference "now" for queries.ts
T0 = NOW - SNAPS * DAY


def run_many(sql, buf):
    # a busy box can make TiDB answer 8027 (schema lease); retry the batch
    for attempt in range(8):
        try:
            cur.executemany(sql, buf)
            return
        except pymysql.err.OperationalError as e:
            if e.args[0] != 8027 or attempt == 7:
                raise
            import time
            time.sleep(2 + attempt * 2)


def ins(table, cols, rows):
    ph = '(' + ','.join(['%s'] * len(cols)) + ')'
    sql = f"INSERT INTO {table} ({','.join(cols)}) VALUES {ph}"
    buf = []
    n = 0
    for r in rows:
        buf.append(r)
        if len(buf) == 2000:
            run_many(sql, buf); n += len(buf); buf = []
    if buf:
        run_many(sql, buf); n += len(buf)
    print(f'  {table}: {n}', flush=True)


acc = [f'712020:{uuid.UUID(int=random.getrandbits(128))}' for _ in range(USERS)]
pids = [str(10000 + i) for i in range(PROJECTS)]
gids = [str(uuid.UUID(int=random.getrandbits(128))) for _ in range(GROUPS)]
sids = [str(10000 + i) for i in range(SCHEMES)]
rids = [str(10002 + i) for i in range(ROLES)]
PERMS = ['BROWSE_PROJECTS', 'CREATE_ISSUES', 'EDIT_ISSUES', 'DELETE_ISSUES', 'ADMINISTER_PROJECTS',
         'ASSIGN_ISSUES', 'RESOLVE_ISSUES', 'CLOSE_ISSUES', 'TRANSITION_ISSUES', 'MOVE_ISSUES',
         'ADD_COMMENTS', 'DELETE_ALL_COMMENTS', 'CREATE_ATTACHMENTS', 'DELETE_ALL_ATTACHMENTS',
         'WORK_ON_ISSUES', 'MANAGE_WATCHERS', 'SET_ISSUE_SECURITY', 'SCHEDULE_ISSUES', 'LINK_ISSUES', 'VIEW_DEV_TOOLS']

# ---- the current fact set (kind, fkey, attrs) ----
keys = []
for i, p in enumerate(pids):
    keys.append(('project', p, {'key': f'PRJ{i}', 'name': f'Project {i} delivery and operations', 'style': 'company' if i % 4 else 'team', 'typeKey': 'software', 'schemeId': sids[i % SCHEMES], 'leadAccountId': acc[i % USERS], 'categoryId': str(10000 + i % 12), 'categoryName': f'Category {i % 12}'}))
for s in sids:
    keys.append(('scheme', s, {'name': f'Permission scheme {s}', 'teamManaged': False}))
    for g in range(60):
        ht = random.choice(['projectRole', 'group', 'applicationRole', 'user', 'projectLead', 'reporter'])
        hp = random.choice(rids) if ht == 'projectRole' else random.choice(gids) if ht == 'group' else random.choice(acc) if ht == 'user' else None
        a = {'schemeId': s, 'grantId': str(20000 + g), 'permission': PERMS[g % len(PERMS)], 'holderType': ht}
        if hp: a['holderParam'] = hp
        keys.append(('grant', f'{s}:{20000 + g}', a))
for r in rids:
    keys.append(('role', r, {'name': f'Role {r}'}))
for p in pids:
    for r in rids:
        for _ in range(random.randint(8, 22)):
            if random.random() < 0.6:
                t, a = 'user', random.choice(acc)
            else:
                t, a = 'group', random.choice(gids)
            keys.append(('role_actor', f'{p}:{r}:{t}:{a}', {'projectId': p, 'roleId': r, 'actorType': t, 'actorId': a}))
for g in gids:
    keys.append(('group', g, {'name': f'team-{g[:8]}-members', 'members': 'collected'}))
    keys.append(('group_access', f'user:jira-software:{g}', {'groupId': g, 'accessType': 'user', 'appKey': 'jira-software'}))
for a in acc:
    for g in random.sample(gids, random.randint(2, 10)):
        keys.append(('group_member', f'{g}:{a}', {'groupId': g, 'accountId': a}))
    keys.append(('person', a, {'displayName': f'Person {a[-6:]}', 'accountType': 'atlassian', 'active': random.random() > 0.08, 'email': None}))
for app in ['jira-software', 'jira-servicedesk', 'jira-product-discovery']:
    keys.append(('app_role', app, {'name': app}))
    for g in random.sample(gids, 20):
        keys.append(('app_role_group', f'{app}:{g}', {'appKey': app, 'groupId': g}))
keys = list({(k, f): (k, f, a) for k, f, a in keys}.values())
print('current facts', len(keys), flush=True)

# change points per key: 2% of keys change at each snapshot after the first
changes = [[] for _ in keys]
per_snap = int(len(keys) * CHURN)
for s in range(2, SNAPS + 1):
    for i in random.sample(range(len(keys)), per_snap):
        changes[i].append(s)
by_first = [[] for _ in range(SNAPS + 2)]
for i, ch in enumerate(changes):
    starts = [1] + ch
    for j, st in enumerate(starts):
        end = (starts[j + 1] - 1) if j + 1 < len(starts) else SNAPS
        by_first[st].append((i, end))
del changes


def facts():
    for s in range(1, SNAPS + 1):
        for i, end in by_first[s]:
            k, f, a = keys[i]
            a = dict(a)
            if s > 1:
                a['v'] = s  # a changed version
            yield (k, f[:400], hashlib.sha256(f'{k}|{f}|{s}'.encode()).hexdigest()[:16], json.dumps(a), s, end)


ins('fact', ['kind', 'fkey', 'vhash', 'attrs', 'first_seen', 'last_seen'], facts())
del by_first

# a running snapshot (396) with its stage filled
cov = json.dumps([{'area': 'group_member', 'target': g, 'status': 'partial', 'reason': 'members over limit'} for g in gids[:150]])
ins('snap', ['seq', 'status', 'trigger_kind', 'collector_mode', 'engine_version', 'started_at', 'updated_at', 'finished_at', 'progress_json', 'coverage_json', 'stats_json', 'points', 'calls', 'content_hash', 'error'],
    ((s, 'complete' if s % 40 else 'partial', 'scheduled' if s % 7 else 'manual', 'app', '4.3.0', T0 + s * DAY, T0 + s * DAY + 900_000, T0 + s * DAY + 900_000, json.dumps({'step': 'DONE', 'batch': 0}), cov, json.dumps({'facts': len(keys)}), 4000, 900, uuid.uuid4().hex * 2, None) for s in range(1, SNAPS + 1)))
cur.execute("INSERT INTO snap (seq, status, trigger_kind, collector_mode, engine_version, started_at, updated_at, progress_json, points, calls) VALUES (%s, 'running', 'scheduled', 'app', '4.3.0', %s, %s, '{}', 0, 0)", (SNAPS + 1, NOW - 600_000, NOW - 60_000))
ins('stage', ['seq', 'kind', 'fkey', 'attrs'], ((SNAPS + 1, k, f[:400], json.dumps(a)) for k, f, a in keys))
ins('job_step', ['snapshot_id', 'step', 'batch', 'status', 'attempts', 'error_code'],
    ((str(s), st, b, 'done', 1, None) for s in range(1, SNAPS + 1) for st in ['SCHEMES', 'PROJECTS', 'GROUPS', 'MEMBERS', 'PEOPLE', 'FINALIZE'] for b in range(5)))

# ---- campaigns and reviews ----
campaigns = [str(uuid.uuid4()) for _ in range(20)]
ins('campaign', ['id', 'name', 'scope_json', 'frequency', 'start_at', 'window_days', 'delegate_rule', 'delegate_map', 'reminder_days', 'key_perms', 'status', 'next_run_at', 'created_by', 'created_at', 'updated_at'],
    ((cid, f'Campaign {i}', json.dumps({'projects': pids[i::20]}), 'quarterly', T0, 14, 'lead', None, '3,7', json.dumps(PERMS[:6]), 'active', NOW + i * DAY, acc[i], T0, T0) for i, cid in enumerate(campaigns)))
runs = [(str(uuid.uuid4()), campaigns[i % 20], 0) for i in range(150)]
ins('campaign_run', ['id', 'campaign_id', 'seq', 'status', 'started_at', 'due_at', 'finished_at', 'review_count', 'error'],
    ((r, cid, random.randint(1, SNAPS), 'done', T0 + i * 2 * DAY, T0 + i * 2 * DAY + 14 * DAY, None, 10, None) for i, (r, cid, _) in enumerate(runs)))
N_REV = S(1500)
reviews = [str(uuid.uuid4()) for _ in range(N_REV)]
ins('review', ['id', 'name', 'scope_json', 'key_perms', 'base_seq', 'compare_seq', 'status', 'created_by', 'created_at', 'due_at', 'item_count', 'signed_by', 'signed_at', 'signer_tz', 'attestation', 'evidence_hash', 'engine_version', 'signature_version', 'coverage_hash', 'campaign_run_id', 'chain_seq', 'prev_review_hash'],
    ((rid, f'Review {i}', json.dumps({'projects': [random.choice(pids)]}), json.dumps(PERMS[:6]), random.randint(1, SNAPS), None, 'signed' if i < N_REV - 60 else 'in_progress', random.choice(acc), T0 + i * 20_000_000, T0 + i * 20_000_000 + 14 * DAY, 300, random.choice(acc) if i < N_REV - 60 else None, T0 + i * 20_000_000 + DAY if i < N_REV - 60 else None, 'Europe/Warsaw', 'I attest', uuid.uuid4().hex * 2, '4.3.0', 2, uuid.uuid4().hex * 2, runs[i % 150][0] if i % 3 else None, (i + 1) if i < N_REV - 60 else None, uuid.uuid4().hex * 2) for i, rid in enumerate(reviews)))


def items():
    for rid in reviews:
        p = random.choice(pids)
        for idx in range(random.randint(150, 450)):
            a = random.choice(acc) if random.random() < 0.8 else random.choice(gids)
            st = 'user' if a.startswith('712020') else 'group'
            yield (rid, idx, f'{st}:{a}:{p}'[:512], st, a, p, None if st == 'user' else a, json.dumps(random.sample(PERMS, 6)), json.dumps(['role:Developers', 'group:jira-software-users']), 'R,G', random.choice([None, 'added', 'removed', 'changed']), random.randint(0, 100), random.choice([None, 'keep', 'keep', 'revoke', 'exception']), None, None, random.choice(acc), NOW - random.randint(0, 300) * DAY)


ins('review_item', ['review_id', 'idx', 'item_key', 'subject_type', 'subject_id', 'project_id', 'group_id', 'permissions', 'reasons', 'path_codes', 'change_kind', 'risk', 'decision', 'note', 'expires_at', 'decided_by', 'decided_at'], items())
ins('review_assignment', ['review_id', 'project_id', 'assignee', 'status', 'due_at', 'submitted_at', 'submitted_by', 'last_reminder_at', 'reminder_count'],
    ((rid, random.choice(pids), random.choice(acc), 'open' if i >= N_REV - 300 else 'submitted', NOW + random.randint(-20, 20) * DAY, None, None, None, 0) for i, rid in enumerate(reviews)))
ins('remediation', ['review_id', 'idx', 'item_key', 'status', 'created_at', 'checked_seq', 'checked_at', 'verified_seq', 'detail', 'check_count'],
    ((reviews[i % N_REV], i // N_REV, f'user:{random.choice(acc)}:{random.choice(pids)}', random.choice(['pending', 'still_present', 'verified', 'verified', 'accepted', 'inconclusive']), NOW - random.randint(0, 390) * DAY, random.randint(1, SNAPS), None, None, None, 1) for i in range(S(30000))))
ins('access_exception', ['id', 'item_key', 'subject_type', 'subject_id', 'project_id', 'group_id', 'permissions', 'justification', 'expires_at', 'status', 'review_id', 'granted_by', 'granted_at', 'closed_at', 'closed_reason'],
    ((str(uuid.uuid4()), f'user:{random.choice(acc)}:{random.choice(pids)}', 'user', random.choice(acc), random.choice(pids), None, json.dumps(PERMS[:3]), 'Contractor needs access for the migration', NOW + random.randint(-200, 200) * DAY, random.choice(['active', 'active', 'expired', 'revoked', 'superseded']), random.choice(reviews), random.choice(acc), NOW - random.randint(0, 390) * DAY, None, None) for _ in range(S(10000))))
ins('verify_job', ['id', 'review_id', 'seq', 'status', 'expected_hash', 'actual_hash', 'started_at', 'finished_at', 'error', 'cursor_kind', 'cursor_fkey'],
    ((str(uuid.uuid4()), random.choice(reviews), random.randint(1, SNAPS), 'done', None, None, NOW - i * DAY, None, None, None, None) for i in range(300)))
ACTIONS = ['review_created', 'review_signed', 'decision', 'settings_changed', 'snapshot_started', 'export']
ins('audit_event', ['at', 'actor', 'action', 'target', 'detail'],
    ((T0 + i * 170_000, random.choice(acc[:400]) if random.random() < 0.7 else 'system', random.choice(ACTIONS), random.choice(reviews), '{"n":1}') for i in range(S(200000))))
ins('notice', ['kind', 'audience', 'project_id', 'account_id', 'ref_id', 'severity', 'title', 'body', 'created_at', 'dismissed_by', 'dismissed_at'],
    ((random.choice(['alert.admin_grant', 'alert.public', 'campaign.reminder', 'digest']), random.choice(['admin', 'project', 'user']), random.choice(pids), random.choice(acc), None, random.choice(['info', 'warn', 'high']), 'New site admin', None, T0 + i * 1_100_000, None, None if random.random() < 0.3 else NOW) for i in range(S(30000))))
ins('privacy_account', ['account_id', 'last_reported', 'closed_at'], ((a, NOW - random.randint(0, 6) * DAY, None) for a in acc))
ins('rate_usage', ['hour_utc', 'points', 'calls'], ((T0 // 3600_000 + h, 100, 20) for h in range(SNAPS * 24)))
cur.execute("INSERT INTO kv (k, v, updated_at) VALUES ('settings', '{}', 0)")
for t in ['fact', 'stage', 'snap', 'review', 'review_item', 'review_assignment', 'remediation', 'access_exception', 'audit_event', 'notice', 'campaign', 'campaign_run', 'job_step', 'privacy_account', 'verify_job', 'rate_usage']:
    cur.execute(f'ANALYZE TABLE {t}')
print('seeded', flush=True)

# ---- LeakRadar canary (the 9 Dec 2026 production failure), in its own database ----
cur.execute(f'USE {DB}_canary')
vals = [uuid.UUID(int=random.getrandbits(128)).hex * 2 for _ in range(130000)]
dets = [f'det_{i}' for i in range(60)]
conts = [f'P{i}' for i in range(400)]
fst = ['open'] * 6 + ['confirmed', 'resolved', 'resolved', 'false_positive', 'accepted_risk']
sample = []


def findings():
    for i in range(400000):
        r = (f'jira:{random.randint(0, 299999)}', random.choice(['jira', 'confluence']), random.choice(conts), f'field:description:{i}', random.choice(dets), random.choice(['critical', 'high', 'medium', 'low', 'info']), random.choice(fst), random.choice(vals))
        if i % 130 == 0:
            sample.append(r)
        yield r


ins('finding', ['item_key', 'product', 'container_key', 'sub_location', 'detector_id', 'severity', 'status', 'value_hmac'], findings())


def sups():
    for _ in range(3000):
        k = random.choice(['value', 'detector_container', 'location'])
        f = random.choice(sample)
        yield (k, f[7] if k == 'value' else None, f[4] if k != 'value' else None, f[2] if k == 'detector_container' else None, f[0] if k == 'location' else None, f[3] if k == 'location' else None, '2027-12-01 00:00:00.000' if random.random() < 0.7 else '2026-01-01 00:00:00.000', None)


ins('suppression', ['scope', 'value_hmac', 'detector_id', 'container_key', 'item_key', 'sub_location', 'expires_at', 'undone_at'], sups())
cur.execute('ANALYZE TABLE finding')
cur.execute('ANALYZE TABLE suppression')
print('seeded canary', flush=True)
