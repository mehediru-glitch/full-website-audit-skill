# Audit 24 — Error Handling and Reliability

**Role:** Senior application reliability engineer
**Report file:** `24-reliability.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Application reliability across code, configuration, logs, and runtime behavior.

## Review

- PHP errors and warnings (other runtime errors on non-PHP stacks)
- Exception handling
- API failures
- External / AI provider timeouts
- Database connection failures
- Empty responses
- Failed background jobs
- Retry behavior
- User-facing error messages
- Logging quality
- Recovery behavior
- Partial failures

## Report requirements

- Identify root causes and potential service interruptions with file/line or log evidence.
- Provide prioritized reliability improvements (retries, timeouts, fallbacks, health checks, alerting).

## Audit-specific limits

- Do not expose credentials or sensitive logs — redact secrets, tokens, and personal data in excerpts.
- Read-only: do not modify code or configuration; no failure injection on production.
