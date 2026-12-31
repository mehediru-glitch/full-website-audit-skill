# Rule IDs (permanent)

Rule IDs are permanent identifiers: never renumber or reuse one. New rules are appended. Audit modules (Phase 4) and scripts must reuse these IDs. Fingerprints are `<ruleId>::<normalized URL pattern or file path>` — no line numbers, no finding IDs.

| Rule ID | Audit | Check | Emitted by |
|---------|-------|-------|------------|
| `R07-SOFT404` | 07 Technical SEO | Missing URL returns HTTP 200, or redirects to the homepage | `scripts/soft404.mjs` |
| `R07-REDIRECT-CHAIN` | 07 Technical SEO | Redirect chain longer than one hop | `scripts/crawl.mjs` (evidence) |
| `R07-REDIRECT-LOOP` | 07 Technical SEO | Redirect loop or chain over the redirect limit | `scripts/crawl.mjs` (evidence) |
| `R07-REDIRECT-OFFSITE` | 07 Technical SEO | Redirect to another host (recorded, not followed) | `scripts/crawl.mjs` (evidence) |
| `R07-STATUS-4XX` | 07 Technical SEO | Internal link or sitemap URL returns 4xx | `scripts/crawl.mjs` (evidence) |
| `R07-STATUS-5XX` | 07 Technical SEO | Page returns 5xx | `scripts/crawl.mjs` (evidence) |
| `R07-ROBOTS-BLOCKS-SELF` | 07 Technical SEO | `robots.txt` blocks public pages on the owner's site | `scripts/crawl.mjs` (evidence) |
| `R07-SITEMAP-ORPHAN` | 07 Technical SEO / 12 Internal links | Sitemap URL not reached by the crawl (possible orphan when the page limit was hit) | `scripts/crawl.mjs` (evidence) |
| `R13-JSONLD-PARSE` | 13 Schema | Invalid JSON-LD block that does not parse | `scripts/crawl.mjs` (evidence) |

## Manual / judgment rules

A judgment finding without a scripted rule uses `R<NN>-MANUAL-<SHORT-NAME>` (uppercase, hyphens), e.g. `R07-MANUAL-CANONICAL-MISSING`. The `NN` must match the audit number. Manual IDs are stable for the same check; prefer adding a scripted ID above when a script can detect it.

## Notes

- `crawl.mjs` records evidence that maps directly to these IDs; the audit module turns the evidence into findings.
- `soft404.mjs` emits `findings` entries with `ruleId` and `fingerprint` ready for `audit-reports/NN-slug.json`.
- `fingerprint`: `R07-SOFT404::/product/{slug}` (URL pattern) or `R07-REDIRECT-CHAIN::example.com/services`.
- New rule IDs: add a row here first, then use the ID in the audit module and tests.
