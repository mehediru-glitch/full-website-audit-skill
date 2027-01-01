# Report Template

Copy the matching skeleton into the report folder (default `audit-reports/`) as `NN-slug.md` and fill every section. Replace `<...>` placeholders; do not leave a section empty — write "None" with a reason.

## Single audit report

```markdown
# Audit NN — <Audit name>

> **Status:** <In progress | Complete | Partial — see Tests not performed>
> **Audited:** <date> · **Target:** <project path> · <public URL(s)>
> **Auditor:** <agent name/model>

## Executive summary

<2–4 sentences: scope, headline verdict, biggest risk.>

| Severity | Count |
|----------|-------|
| P0 Critical | <n> |
| P1 High | <n> |
| P2 Medium | <n> |
| P3 Low | <n> |

**Top actions:**
1. <finding ID — one-line action>
2. <...>
3. <...>

**Findings index**

| ID | Severity | Title | Affected URL / file | Fix effort |
|----|----------|-------|---------------------|------------|
| A<NN>-001 | P1 | <title> | `<file>:<line>` | Low |

## Scope & coverage

- **Pages / URLs inspected:** checked <X> of <Y> URLs — <how sampled: all, or N per template + homepage/conversion pages>; findings apply to the sampled URLs, wider reach stated as an estimate
- **Templates / files inspected:** <paths>
- **Access used:** <browser tools, GSC export, read-only DB, test account, none>
- **Known gaps:** <pages or areas not reached, and why>

## Complete findings

Group findings by severity in this order, using bold labels (not headings) so every finding keeps its `### A07-001 — <title>` heading from `references/finding-template.md`. Every finding includes **Rule ID** from `references/rule-ids.md`, or `R<NN>-MANUAL-<SHORT-NAME>` for judgment findings.

**P0 — Critical**

<none | findings>

**P1 — High**

<findings>

**P2 — Medium**

<findings>

**P3 — Low**

<findings>

## Tests performed

- <concrete check — command, tool, query, or browser render, and result summary>

## Tests not performed

- <check> — <reason: no access / unavailable tool / out of scope> — **needed:** <exact data or access required>

## Prioritized repair roadmap

| Order | Finding | Severity | Fix effort | Expected impact | Depends on |
|-------|---------|----------|------------|-----------------|------------|
| 1 | <ID> | P1 | Low | <impact> | <none or other ID> |

## Fix log

<!-- Fill only after an approved fix pass; otherwise write "No fixes applied in this pass." -->

| Finding | Status | Change (file:line) | Verification evidence | Re-audit result |
|---------|--------|--------------------|-----------------------|-----------------|
| <ID> | <Verified / Fixed – unverified / Blocked / Reopened> | <change> | <evidence> | <result> |

## Candidate decisions

<!-- Only when analyze.mjs produced candidates-<NN>.json. Every candidate must appear as a finding above or in this table with a reason. -->

| Fingerprint | Decision | Reason |
|-------------|----------|--------|
| <R07-...::/pattern> | rejected | <why this candidate is not a finding> |
| <R07-...::/pattern> | severity changed <default> -> <new> | <why the severity changed> |
```

## Full-suite summary (`audit-reports/MASTER-AUDIT-SUMMARY.md`)

```markdown
# Master Audit Summary

> **Audited:** <date> · **Target:** <project path> · <public URL(s)>
> **Audits run:** <n>/25 · **Not applicable:** <IDs + reason> · **Skipped:** <IDs + reason>

## Executive summary

<Headline verdict across the site, biggest risks, and what an owner should fix first.>

| Severity | Count (all audits) | Audits with findings |
|----------|--------------------|----------------------|
| P0 Critical | <n> | <IDs> |
| P1 High | <n> | <IDs> |
| P2 Medium | <n> | <IDs> |
| P3 Low | <n> | <IDs> |

## Cross-audit top priorities

| Order | Finding(s) | Audit | Why first |
|-------|-----------|-------|-----------|
| 1 | <IDs> | <NN> | <impact × effort × dependency reasoning> |

## Audit status table

| Audit | Report | Status | P0 | P1 | P2 | P3 | Notes |
|-------|--------|--------|----|----|----|----|-------|
| 01 UI/UX | `01-ui-ux.md` | <Complete / Partial / Not run / N/A> | | | | | |
| ... | | | | | | | |

## Phased repair roadmap

| Phase | Audits / findings | Focus | Exit criteria |
|-------|-------------------|-------|---------------|
| 1 | <IDs> | <theme> | <what "done" means, verifiable> |

## Coverage gaps

- <what remains untested across the suite and what it needs>
```
