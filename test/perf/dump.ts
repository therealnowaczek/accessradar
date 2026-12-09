// Prints the schema and the statements as JSON for run.py. Run with: npx tsx test/perf/dump.ts
import { CANARY_DDL, QUERIES, SCHEMA_DDL } from './queries';

process.stdout.write(JSON.stringify({ ddl: SCHEMA_DDL, canaryDdl: CANARY_DDL, queries: QUERIES }));
