---
name: full-website-audit
description: Use when asked to audit, review, diagnose, grade, or fix a website or web app — full-site audit, 25-point audit, website health check, pre-launch audit, or a single discipline such as UI/UX, branding, mobile responsiveness, accessibility, user journey, conversion, technical SEO, on-page SEO, content quality/E-E-A-T, AEO/GEO, Search Console, internal linking, schema, Core Web Vitals, speed, PHP quality, MySQL performance, architecture, JS/CSS, media, functionality, cross-browser, admin, reliability, or competitors. Also use to fix, apply, or verify audit findings and re-audit after fixes.
license: MIT
compatibility: Any Agent Skills-compatible coding agent (OpenCode, Claude Code, Cursor, Codex). Markdown-only, no scripts or dependencies. Browser tooling, Search Console exports, and read-only database access are optional per audit; when unavailable the report records the gap.
metadata:
  version: "1.1.0"
---

# Full Website Audit

## Overview

A 25-discipline website audit suite that also fixes what it finds. Each audit is a read-only investigation that produces an evidence-based report: every finding is tied to a real URL, file path, line number, or measurement, graded P0–P3, with a recommended fix and a verification method. After you approve specific findings, a separate fix pass applies the fixes, verifies them, and re-audits the affected scope.

## Before you start

**Paths:** every path written as `references/...` or `scripts/...` is relative to **this skill's folder** (the folder containing this `SKILL.md`), never to the audited project. Report paths (`audit-reports/...`) are the only ones relative to the audited project.

Establish these inputs; ask only for what is missing and cannot be discovered from the project:

- **Target:** source project path and public URL(s), if deployed
- **Access:** Search Console / analytics, read-only database, test environment (only if the chosen audit needs them)
- **Scope:** one audit, or the full 25-audit suite

Never fabricate data for a missing input. Record it under **Tests not performed** and state exactly what access or artifact is needed.

**Choosing scope when the user is unsure:** if they just ask "is my site okay?" or "where do I start?", offer the fast start (4 audits, highest impact first): **21** functionality → **07** technical SEO → **03** mobile → **04** accessibility. Mention the full 25-audit suite as the next step. If the user asks for "the audit" on a specific concern (SEO, speed, UX, security-adjacent code quality), pick the matching audit from the routing table instead of the full suite.

## Running an audit

1. Pick the audit from the routing table below.
2. Read `references/master-rules.md`, `references/finding-template.md`, and `references/report-template.md` (required, once per session).
3. Read the audit reference file for that number.
4. Inspect the whole project — every relevant page, template and feature, not just the homepage.
5. Copy the report skeleton from `references/report-template.md` into `audit-reports/NN-slug.md` in the target project (create the folder if missing) and fill it in.
6. Stop. Do not modify code. Fixes happen only in a later, separately approved pass (see **Fix mode**).

Run **one audit per pass** unless the user explicitly asks for the full suite. For a full suite, follow the phase order below and finish with `audit-reports/MASTER-AUDIT-SUMMARY.md`.

## Audit routing table

| # | Audit | Reference file | Report file | Phase |
|---|-------|----------------|-------------|-------|
| 01 | UI/UX design | `references/audits/01-ui-ux.md` | `audit-reports/01-ui-ux.md` | 2 |
| 02 | Branding & visual consistency | `references/audits/02-branding.md` | `audit-reports/02-branding.md` | 2 |
| 03 | Mobile responsiveness | `references/audits/03-mobile.md` | `audit-reports/03-mobile.md` | 2 |
| 04 | Accessibility (WCAG 2.2 AA) | `references/audits/04-accessibility.md` | `audit-reports/04-accessibility.md` | 7 |
| 05 | User journey | `references/audits/05-user-journey.md` | `audit-reports/05-user-journey.md` | 2 |
| 06 | Conversion rate optimization | `references/audits/06-conversion.md` | `audit-reports/06-conversion.md` | 8 |
| 07 | Technical SEO | `references/audits/07-technical-seo.md` | `audit-reports/07-technical-seo.md` | 3 |
| 08 | On-page SEO | `references/audits/08-on-page-seo.md` | `audit-reports/08-on-page-seo.md` | 3 |
| 09 | Content quality & E-E-A-T | `references/audits/09-content.md` | `audit-reports/09-content.md` | 6 |
| 10 | AI search optimization (AEO/GEO) | `references/audits/10-ai-search.md` | `audit-reports/10-ai-search.md` | 8 |
| 11 | Google Search Console | `references/audits/11-search-console.md` | `audit-reports/11-search-console.md` | 6 |
| 12 | Internal linking & sitemap | `references/audits/12-internal-links.md` | `audit-reports/12-internal-links.md` | 3 |
| 13 | Schema & structured data | `references/audits/13-schema.md` | `audit-reports/13-schema.md` | 6 |
| 14 | Core Web Vitals | `references/audits/14-core-web-vitals.md` | `audit-reports/14-core-web-vitals.md` | 4 |
| 15 | Website speed | `references/audits/15-performance.md` | `audit-reports/15-performance.md` | 4 |
| 16 | PHP code quality | `references/audits/16-php-quality.md` | `audit-reports/16-php-quality.md` | 1 |
| 17 | MySQL database performance | `references/audits/17-mysql.md` | `audit-reports/17-mysql.md` | 5 |
| 18 | Backend architecture | `references/audits/18-architecture.md` | `audit-reports/18-architecture.md` | 5 |
| 19 | JavaScript & CSS | `references/audits/19-frontend.md` | `audit-reports/19-frontend.md` | 2 |
| 20 | Image & media optimization | `references/audits/20-media.md` | `audit-reports/20-media.md` | 4 |
| 21 | Complete functionality testing | `references/audits/21-functionality.md` | `audit-reports/21-functionality.md` | 1 |
| 22 | Cross-browser compatibility | `references/audits/22-browser.md` | `audit-reports/22-browser.md` | 7 |
| 23 | Admin dashboard | `references/audits/23-admin.md` | `audit-reports/23-admin.md` | 1 |
| 24 | Error handling & reliability | `references/audits/24-reliability.md` | `audit-reports/24-reliability.md` | 1 |
| 25 | Competitor & business audit | `references/audits/25-competitors.md` | `audit-reports/25-competitors.md` | 8 |

**Execution phases:** 1 Functionality, admin, PHP, reliability (critical) → 2 UI/UX, branding, mobile, journey, JS/CSS → 3 Technical SEO, on-page SEO, internal links → 4 Core Web Vitals, speed, media → 5 MySQL, architecture → 6 Content, Search Console, schema → 7 Accessibility, cross-browser → 8 Conversion, AI search, competitors (growth).

Stack-specific audits: **16** requires PHP source; **17** requires MySQL/MariaDB access. If the stack differs, mark the audit **Not applicable** and say why instead of inventing findings.

## Fix mode (after approval)

Triggered by requests like "fix A07-001", "apply the P1 fixes", "fix and verify". Fixes never happen inside an audit pass.

1. Require explicit approval: the finding IDs (or severity/audit scope) the user approved. If the user says "fix everything", confirm they mean all **Open** findings.
2. Read `references/fix-workflow.md` before changing anything.
3. Apply the smallest fix that resolves each approved finding, following the project's existing conventions.
4. Verify with the finding's **Verification method**, run the project's lint/typecheck/tests, update the finding **Status**, and append a **Fix log** entry to the report.
5. Re-audit the affected scope using the same audit reference, then mark findings **Verified**, **Reopened**, or **Fixed – unverified**. Record the re-audit result.
6. Stop and report: what changed (file:line), verification evidence, rollback path, and anything **Blocked** or still open.

## Hard rules

- **Read-only during an audit:** never edit code, files, data, or database structure; never delete anything.
- **Edits only in an approved fix pass:** follow `references/fix-workflow.md`; never change anything the user did not approve.
- **No fabrication:** never invent findings, measurements, scores, competitor data, testimonials, or credentials.
- **No secrets:** never reveal API keys, tokens, passwords, or sensitive logs in reports or chat.
- **Authorized tests only:** functional or state-changing tests run only in an authorized test environment — never destructive actions on production.
- **Separate fact from assumption:** label confirmed issues, hypotheses, automated findings, and manual checks.
- **Report coverage honestly:** do not claim an audit is complete while important pages or features remain untested.

## Report format

- Start from the skeleton in `references/report-template.md`; one finding = one entry built from `references/finding-template.md` (ID, category, URL, file:line, problem, evidence, severity, confidence, status, impact, fix, verification).
- Severity: **P0** Critical, **P1** High, **P2** Medium, **P3** Low.
- Full report sections: Executive summary, Scope & coverage, Complete findings, Tests performed, Tests not performed, Prioritized repair roadmap; after an approved fix pass also **Fix log**.
- All reports live in `audit-reports/` in the audited project — the file name is the **Report file** column above. A full suite also writes `audit-reports/MASTER-AUDIT-SUMMARY.md`.

## When NOT to use

- Penetration testing or security vulnerability exploitation — this suite is not a security audit.
- Fixing without a report: fixes need finding IDs; run the audit first, or name the findings explicitly.
