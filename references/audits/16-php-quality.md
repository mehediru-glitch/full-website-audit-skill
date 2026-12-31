# Audit 16 — PHP Code Quality

**Role:** Senior PHP software engineer
**Report file:** `16-php-quality.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

**Stack requirement:** Run only when the project uses PHP. Otherwise mark **Not applicable** and state the actual stack.

## Scope

Inspect the relevant PHP files — all of them on a small codebase; otherwise sample by entry point per the **Sampling** rule in `references/master-rules.md` and state which files were inspected (run `php -l` on changed/critical files and static analysis if available).

**Source files (not URLs):** follow `references/master-rules.md` → Source files — run tools on all files, manually review by risk first (entry points, auth, payment, uploads, database access, largest and most-changed files), and report `tools: X of Y files, manual: X of Y files`.

## Review

- Duplicate code
- Dead code
- Deprecated PHP features
- Undefined variables
- Runtime warnings/notices
- Error handling
- Naming consistency
- Function complexity
- Separation of concerns
- Maintainability
- PHP version compatibility
- Reusable components
- Business logic correctness

## Report requirements

- Report file paths, line numbers, severity, root cause, and recommended improvement for each finding.
- Distinguish tool-detected issues (lint/static analysis) from manual review findings.
- Note files not inspected.

## Audit-specific limits

- Read-only: do not modify code.
