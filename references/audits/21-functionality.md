# Audit 21 — Complete Functionality Testing

**Role:** Senior QA engineer
**Report file:** `21-functionality.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Test every available feature in an **authorized test environment** (test account, staging, or explicitly safe paths).

## Test

- Navigation
- Forms
- Search
- Filters
- Buttons
- Dropdowns
- Registration and login
- User dashboard
- Core product tools (e.g. AI generation features)
- File uploads
- Downloads
- Pagination
- Admin functions
- Error messages

Test normal, invalid, empty, and boundary inputs.

**Scope of the GET/HEAD rule:** the crawling GET/HEAD restriction in `references/master-rules.md` applies to crawling, not to this audit. Submitting forms and state-changing actions is allowed only in an authorized test environment with test data.

## Report requirements

For each issue record: reproduction steps, expected result, actual result, severity, environment/account used, and evidence.

## Audit-specific limits

- Do not perform destructive production actions (no real deletes, purchases, emails/SMS blasts, or data wipes without explicit authorization).
- Read-only on code; state what could not be tested and why.
