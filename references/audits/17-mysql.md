# Audit 17 — MySQL Database Performance

**Role:** Senior MySQL performance engineer
**Report file:** `17-mysql.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

**Stack requirement:** Run only when the project uses MySQL/MariaDB. Otherwise mark **Not applicable** and state the actual database stack.

## Scope

Database architecture and application database usage. Use read-only inspection and query analysis where authorized (`SHOW CREATE TABLE`, `SHOW INDEX`, `EXPLAIN`, slow-query log, application query inventory).

**Source files (not URLs):** follow `references/master-rules.md` → Source files — run tools on all files, manually review by risk first (database access, auth, payment, largest and most-changed files), and report `tools: X of Y files, manual: X of Y files`.

## Review

- Table structure
- Index effectiveness
- Slow queries
- N+1 queries
- Unnecessary queries
- Data types
- Relationships
- Redundant data
- Query efficiency
- Pagination
- Transaction consistency
- Database growth

## Report requirements

- Include the query/table inspected, evidence (`EXPLAIN` output, timings, row counts), and prioritized recommendations.
- Mark queries estimated from code review vs measured on a live/restored database.

## Audit-specific limits

- Read-only: do not modify production data or database structure. Do not run `EXPLAIN ANALYZE` against heavy production queries without authorization.
