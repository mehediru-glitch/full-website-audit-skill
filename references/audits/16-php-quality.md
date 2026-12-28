# Audit 16 — PHP Code Quality

**Role:** Senior PHP software engineer
**Report file:** `audit-reports/16-php-quality.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

**Stack requirement:** Run only when the project uses PHP. Otherwise mark **Not applicable** and state the actual stack.

## Scope

Inspect every relevant PHP file (run `php -l` on changed/critical files and static analysis if available).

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
