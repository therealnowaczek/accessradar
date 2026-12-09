# AccessRadar Forge SQL stress test

Runs every statement AccessRadar sends to Forge SQL (`queries.ts`, 75 statements plus the canary)
against a local TiDB 8.5.1 with the Forge limits: 16 MiB per query, SELECT 5 s, DML 10 s, response
4 MiB, spill to disk off. For each statement it records pass or fail, the time, and the smallest
memory quota (bisection, 0.25 to 1024 MiB) under which it still runs. DML runs in a transaction
that is rolled back. Not part of `npm test`. Never point it at a Forge install.

```
tiup install tidb:v8.5.1
~/.tiup/components/tidb/v8.5.1/tidb-server -store unistore -path /tmp/ar-tidb -P 4031 -status 10131 &
python3 -m venv /tmp/perf-venv && /tmp/perf-venv/bin/pip install pymysql
/tmp/perf-venv/bin/python test/perf/run.py --port 4031 --seed --scale 1.0   # seed once
/tmp/perf-venv/bin/python test/perf/run.py --port 4031                      # rerun on the same data
/tmp/perf-venv/bin/python test/perf/run.py --port 4031 --only AFTER --json out.json
```

`--scale` scales users, projects, groups and reviews; `--snaps` sets the snapshot history length
(default 395 days, the default retention). The runner exits 1 when a statement marked
`expect: 'pass'` fails.

## Data set (scale 1.0, the default)

A 10,000-user site: 800 projects, 600 groups, 120 permission schemes, 6 roles, daily snapshots for
395 days with 2% of facts changing per snapshot (about 150k valid facts, about 1.3M fact rows),
a running snapshot with 150k staged rows, 1,500 reviews with about 450k items, 200k audit events,
30k notices, 30k remediations, 10k exceptions. That is roughly 5 times a realistic largest customer.

The run reported in the PR used `--scale 0.1 --snaps 120` (about 15k valid facts, 50k fact rows,
150 reviews, 45k review items, 20k audit events): the box was shared and loaded (load average 50+),
and the full seed did not finish in a useful time. Treat memory numbers from this size as a lower
bound; the unbounded deletes grow linearly with the table.

## Canary

`CANARY LeakRadar coverage count ...` is the query that failed in production on 9 Dec 2026
(OR in a correlated NOT EXISTS over 400k findings, 3k suppressions, in the `ar_perf_canary`
database). It must keep failing (`expect: 'known'`). If it passes, the data set or the limits are wrong.

## Adding a statement

Add it to `queries.ts` with its source file, run it on the large data set, and keep the checklist:
no OR in a correlated subquery, no anti join feeding an aggregate, every WHERE/ORDER BY column
indexed, every SELECT has a LIMIT or an aggregate, DELETE and UPDATE are batched with a cap.
