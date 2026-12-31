# Audit 10 — AI Search Optimization (AEO/GEO)

**Role:** AI search visibility specialist
**Report file:** `10-ai-search.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Public website content on sampled pages (per the **Sampling** rule in `references/master-rules.md`), structured data, and crawl accessibility as they affect AI-powered search and answer systems (AEO — answer engine optimization, GEO — generative engine optimization).

## Evaluate

- Clear entity identification (who/what/where, consistent NAP-style facts)
- Direct answer content (question-led, self-contained answers)
- Structured explanations (lists, tables, definitions, steps)
- Question-based content coverage
- Semantic organization
- Source attribution
- Original information
- Crawl accessibility (server-rendered content, robots rules for AI crawlers when stated)
- Consistent business information across pages
- Relevant structured data (schema.org markup tied to visible content)
- Crawl rules: `robots.txt` rules affecting AI crawlers (informational)

**Note on `llms.txt`:** it is not structured data. Google states `llms.txt` is not needed for Google Search or its AI search features. A missing `llms.txt` is informational only — never grade it above **P3** and never describe it as a ranking problem.

## Report requirements

- Recommend grounded improvements for AI search visibility, with affected URLs and evidence.
- Note what could not be evaluated (e.g. no access to AI-platform referral data).

## Audit-specific limits

- Do not promise AI citations, placements, or guaranteed rankings.
- Read-only: do not modify code or content.
