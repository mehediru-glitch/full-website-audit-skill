# Rule IDs (permanent)

<!-- Generated from references/rules.json by scripts/generate-rule-ids.mjs. Do not edit by hand. -->

Rule IDs are permanent identifiers: never renumber or reuse one. New rules are appended to `references/rules.json` and this file is regenerated. Audit modules and `scripts/analyze.mjs` reuse these IDs. Fingerprints are `<ruleId>::<normalized URL pattern or file path>` — no line numbers, no finding IDs.

## Ownership (from references/master-rules.md)

- Alt text: audit 04
- Broken links and orphan pages: audit 12
- Render-blocking: audit 15
- Layout shift: audit 14

## Manual / judgment rules

Manual or judgment rules use `R<NN>-MANUAL-<SHORT-NAME>` (the `NN` matches the audit). They have `evidenceNeeded: ["manual"]`: `analyze.mjs` reports them as **not tested** until a human/agent checks them.

## Rules

| Rule ID | Audit | Type | Title | Default severity | Evidence needed |
|---------|-------|------|-------|------------------|-----------------|
| `R07-MANUAL-HREFLANG` | 07 | manual | Hreflang annotations are absolute, self-referencing and reciprocal | P2 | `manual` |
| `R07-REDIRECT-CHAIN` | 07 | scripted | Redirect chain longer than one hop | P2 | `crawl.json` |
| `R07-REDIRECT-LOOP` | 07 | scripted | Redirect loop or chain over the redirect limit | P1 | `crawl.json` |
| `R07-REDIRECT-OFFSITE` | 07 | scripted | Redirect to another host (recorded, not followed) | P2 | `crawl.json` |
| `R07-ROBOTS-BLOCKS-SELF` | 07 | scripted | robots.txt blocks public pages on the owner's site | P2 | `crawl.json` |
| `R07-SITEMAP-ERROR` | 07 | scripted | Sitemap fetch or parse error | P2 | `crawl.json` |
| `R07-SOFT404` | 07 | scripted | Missing URL returns 200 or redirects instead of a clear 404 (likely soft 404) | P2 | `soft404.json` |
| `R07-STATUS-4XX` | 07 | scripted | Crawled URL returns 4xx | P2 | `crawl.json` |
| `R07-STATUS-5XX` | 07 | scripted | Crawled URL returns 5xx or request fails | P1 | `crawl.json` |
| `R08-CANONICAL-CROSS-HOST` | 08 | scripted | Canonical URL points to a different site host | P2 | `crawl.json` |
| `R08-DESCRIPTION-DUPLICATE` | 08 | scripted | Multiple pages share the same meta description | P3 | `crawl.json` |
| `R08-DESCRIPTION-MISSING` | 08 | scripted | HTML page has no meta description | P3 | `crawl.json` |
| `R08-MANUAL-CANONICAL-CONFLICT` | 08 | manual | Conflicting canonical signals | P3 | `manual` |
| `R08-MANUAL-HEADINGS` | 08 | manual | Heading structure helps users navigate the page | P3 | `manual` |
| `R08-MANUAL-MULTILINGUAL` | 08 | manual | Non-Latin scripts and multilingual pages render correctly | P3 | `manual` |
| `R08-MANUAL-SOCIAL-META` | 08 | manual | Open Graph / social metadata missing or wrong on shareable pages | P3 | `manual` |
| `R08-RENDERED-DIFF` | 08 | scripted | Rendered title, canonical, robots directive, main heading or main content is missing/different from raw HTML, or internal links appear mostly after rendering | P3 | `browser.json` |
| `R08-TITLE-DUPLICATE` | 08 | scripted | Multiple pages share the same non-empty title | P3 | `crawl.json` |
| `R08-TITLE-MISSING` | 08 | scripted | HTML page has no <title> or an empty title | P2 | `crawl.json` |
| `R12-BROKEN-INTERNAL` | 12 | scripted | Internal link points to a URL that returns 4xx/5xx or errors | P2 | `crawl.json` |
| `R12-INTERNAL-REDIRECT` | 12 | scripted | Internal link points to a URL that redirects | P3 | `crawl.json` |
| `R12-MANUAL-ANCHOR-TEXT` | 12 | manual | Anchor text describes the linked page | P3 | `manual` |
| `R12-MANUAL-IA` | 12 | manual | Navigation, breadcrumbs and topic clusters help discovery | P3 | `manual` |
| `R12-ORPHAN-SITEMAP` | 12 | scripted | Sitemap URL not reached by the crawl (orphan or possible orphan) | P3 | `crawl.json` |
| `R13-JSONLD-PARSE` | 13 | scripted | Invalid JSON-LD block does not parse | P2 | `crawl.json` |
| `R13-MANUAL-CURRENT-TYPES` | 13 | manual | Markup targets current Google rich result types | P3 | `manual` |
| `R13-MANUAL-VALIDATION` | 13 | manual | Chosen schema types have required/recommended properties | P3 | `manual` |
| `R13-MANUAL-VISIBLE` | 13 | manual | Structured data describes visible page content | P3 | `manual` |

## Notes

- `scripts/analyze.mjs` reads `rules.json` and writes candidate findings; a rule is always one of `pass`, `fail`, `not applicable` or `not tested`. Missing evidence is `not tested`, never `pass`.
- Source URLs and date checked for every rule are in `references/rules.json`.
- There is no fixed title or description character-limit rule: Google publishes no such limit.
