# Audit 18 — Backend Architecture

**Role:** Senior software architect
**Report file:** `18-architecture.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

The entire backend architecture of the application.

**Source files (not URLs):** follow `references/master-rules.md` → Source files — run tools on all files, manually review by risk first (entry points, auth, payment, uploads, database access, largest and most-changed files), and report `tools: X of Y files, manual: X of Y files`.

## Evaluate

- Folder structure
- Routing
- Controllers
- Models
- Templates
- Service separation
- Configuration management
- API integration
- External / AI provider integration
- Background processing
- Shared hosting compatibility (when relevant)
- Scalability
- Maintainability
- Dependency management

## Report requirements

- Identify architectural weaknesses with file/folder evidence and recommend practical improvements.
- Prefer incremental, low-risk improvements — avoid recommending unnecessary rewrites.
- Note which constraints (e.g. shared hosting, legacy DB) shape the recommendations.

## Audit-specific limits

- Read-only: do not modify code or configuration.
