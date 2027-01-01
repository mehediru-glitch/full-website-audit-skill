# Audit 08 — On-Page SEO

**Report file:** `08-on-page-seo.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`, `references/rules.json` (`R08-*` rules)

## Applies when / Not applicable when

Applies when sampled pages return HTML with titles, descriptions, headings, canonicals or social metadata. Not applicable for JSON APIs, feeds, binary downloads without HTML pages, or unauthorized targets; mark **Not applicable** with the reason.

## Inputs needed

- Crawl evidence (`evidence/crawl.json`) from `crawl.mjs` (titles, descriptions, canonicals, h1–h6, hreflang, lang, Open Graph).
- Optional `evidence/browser.json` from `browser.mjs` (raw vs rendered metadata; JS-injected titles/links).
- Source templates when titles/descriptions are generated.

## Run

```
node scripts/crawl.mjs <url> --out <report folder>/evidence --max-pages 300
node scripts/browser.mjs <url> --out <report folder>/evidence --max-pages 10 [--tools <tools folder>]
node scripts/analyze.mjs <report folder>/evidence --audit 08 --out <report folder>/evidence
```

`browser.mjs` is optional (needs Playwright + installed Chrome/Edge; missing tools exit 2 with the install command — ask the owner first, never download a browser). When not run, `R08-RENDERED-DIFF` stays **not tested**. `analyze.mjs` writes `candidates-08.json`; every candidate becomes a finding or a Candidate decisions table row with a reason (rejected or severity changed).

**Manual fallback (Node or browser missing):** fetch sampled pages with the owner's HTTP tool; read title, description, canonical, headings, Open Graph and hreflang from raw HTML; compare with devtools rendered DOM. Record skipped scripts under **Tests not performed**.

## Checks

| Rule ID | Check | How to measure | Fails when | Severity | Scripted, Manual or Judgment |
|---|---|---|---|---|---|
| R08-TITLE-MISSING | HTML page has a title | `crawl.json` pages[].html.title | null or blank | P2 | Scripted |
| R08-TITLE-DUPLICATE | Titles differ per page | Normalize non-empty `pages[].html.title`; one finding per duplicated text across templates, all URLs listed; exclude non-200, noindex, redirecting, non-self-canonical pages | ≥2 eligible pages share one title | P3 | Scripted |
| R08-DESCRIPTION-MISSING | Meta description present | `crawl.json` pages[].html.description | null or blank | P3 | Scripted |
| R08-DESCRIPTION-DUPLICATE | Descriptions differ per page | Same eligibility and grouping as titles | ≥2 eligible pages share one description | P3 | Scripted |
| R08-CANONICAL-CROSS-HOST | Canonical points at this site | Resolve `pages[].html.canonical`; compare host ignoring `www` | canonical host differs from page host | P2 | Scripted |
| R08-RENDERED-DIFF | Raw and rendered metadata agree | `browser.json` pages[].contentDifferences (title, canonical, robots, h1, main content, internal links mostly after rendering); one entry per page, not per viewport; small link-count changes are information only | non-empty blocking difference | P3 | Scripted |
| R08-MANUAL-CANONICAL-CONFLICT | One clear canonical signal | Inspect head + headers + source for multiple canonicals or conflicts with redirects/hreflang/noindex | conflicting signals | P3 | Manual |
| R08-MANUAL-HEADINGS | Headings help navigation | Open rendered page with screenshot + named principle; check main title clarity | headings missing/confusing | P3 | Judgment |
| R08-MANUAL-MULTILINGUAL | Bangla/RTL and mixed-language rendering | Render real Bangla and one right-to-left (Arabic) page; check `lang`, glyph coverage, line breaking, direction (`dir="auto"` for mixed) | missing `lang`, tofu glyphs, clipped/overlapping or wrong-direction text | P3 | Judgment |
| R08-MANUAL-SOCIAL-META | Open Graph metadata on shareable pages | Check `pages[].html.openGraph` against ogp.me basics (og:title, og:type, og:image, og:url) | required tags missing/wrong on shareable pages | P3 | Manual |

There is **no fixed character-limit rule** for titles or descriptions: Google publishes no limit and truncates visually. Flag only missing, duplicated or misleading text — not "too long".

## False positives

Missing titles/descriptions are not always ranking failures (Google may generate them). Duplicate titles/descriptions can be intentional on paginated/filtered views; a sample may miss the canonical page. Cross-host canonicals may be deliberate (CDN/alternate domain). JS may intentionally update titles or links; confirm the result is crawlable; small link-count changes are information only. Open Graph is not a Google Search ranking factor. No fixed heading order/count requirement. Multilingual judgments need real screenshots.

## Owned by another audit

- Alt text — **04 Accessibility** (check only if 04 is not run, naming 04).
- Broken links/orphans — **12**; render-blocking — **15**; layout shift — **14**.

## Sources

Official documentation opened and checked 2027-01-01:

- https://developers.google.com/search/docs/appearance/title-link
- https://developers.google.com/search/docs/appearance/snippet
- https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- https://developers.google.com/search/docs/crawling-indexing/links-crawlable
- https://developers.google.com/search/docs/specialty/international/localized-versions
- https://developers.google.com/search/docs/fundamentals/seo-starter-guide
- https://ogp.me/
