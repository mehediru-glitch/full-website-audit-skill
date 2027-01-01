# Audit 08 — On-Page SEO

**Report file:** `08-on-page-seo.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`, `references/rules.json` (`R08-*` rules)

## Applies when / Not applicable when

Applies when sampled pages return HTML with titles, descriptions, headings, canonicals or social metadata. Not applicable for JSON APIs, feeds, or binary-only downloads with no HTML pages, or unauthorized targets. Mark **Not applicable** with the reason.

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

`browser.mjs` is optional (needs Playwright + installed Chrome/Edge; missing tools exit 2 with the install command — ask the owner first, never download a browser). When not run, `R08-RENDERED-DIFF` stays **not tested**. `analyze.mjs` writes `candidates-08.json`; every candidate must become a finding or be listed in a Candidate decisions table with a reason (rejected or severity changed) — never silently drop one.

**Manual fallback (Node or browser missing):** fetch sampled pages with the owner's HTTP tool; read `<title>`, meta description, canonical, headings, Open Graph and hreflang from raw HTML; compare with the rendered DOM in devtools. Record skipped scripts under **Tests not performed**.

## Checks

| Rule ID | Check | How to measure | Fails when | Severity | Scripted, Manual or Judgment |
|---|---|---|---|---|---|
| R08-TITLE-MISSING | HTML page has a title | `crawl.json` pages[].html.title | null or blank | P2 | Scripted |
| R08-TITLE-DUPLICATE | Titles differ per page | Normalize non-empty `pages[].html.title`; compare across pages | ≥2 pages share one title | P3 | Scripted |
| R08-DESCRIPTION-MISSING | Meta description present | `crawl.json` pages[].html.description | null or blank | P3 | Scripted |
| R08-DESCRIPTION-DUPLICATE | Descriptions differ per page | Normalize non-empty `pages[].html.description` | ≥2 pages share one description | P3 | Scripted |
| R08-CANONICAL-CROSS-HOST | Canonical points at this site | Resolve `pages[].html.canonical`; compare host ignoring `www` | canonical host differs from page host | P2 | Scripted |
| R08-RENDERED-DIFF | Raw and rendered metadata agree | `browser.json` pages[].viewports.*.differences (title, canonical, h1, link count) | any difference recorded | P3 | Scripted |
| R08-MANUAL-CANONICAL-CONFLICT | One clear canonical signal | Inspect head + headers + source for multiple canonicals or conflicts with redirects/hreflang/noindex | conflicting signals | P3 | Manual |
| R08-MANUAL-HEADINGS | Headings help navigation | Open rendered page with screenshot + named principle; check main title clarity | headings missing/confusing | P3 | Judgment |
| R08-MANUAL-MULTILINGUAL | Bangla/RTL and mixed-language rendering | Render real Bangla and one right-to-left (Arabic) page; check `lang`, glyph coverage, line breaking, direction (`dir="auto"` for mixed) | missing `lang`, tofu glyphs, clipped/overlapping or wrong-direction text | P3 | Judgment |
| R08-MANUAL-SOCIAL-META | Open Graph metadata on shareable pages | Check `pages[].html.openGraph` against ogp.me basics (og:title, og:type, og:image, og:url) | required tags missing/wrong on shareable pages | P3 | Manual |

There is **no fixed character-limit rule** for titles or descriptions: Google publishes no such limit and truncates visually. Flag only missing, duplicated or misleading text — not "too long".

## False positives

Missing titles/descriptions are not always ranking failures (Google may generate them). Duplicate titles/descriptions can be intentional on paginated/filtered views; a sample may miss the canonical page. Cross-host canonicals may be deliberate (CDN/alternate domain). JS may intentionally update titles or inject links; confirm the result is crawlable. Open Graph is not a Google Search ranking factor. Heading order/count has no fixed requirement; judge readability. Multilingual judgments need real screenshots.

## Owned by another audit

- Alt text — owned by **04 Accessibility**; check here only if 04 is not run, naming owner 04.
- Broken links/orphans — **12 Internal links**; render-blocking — **15**; layout shift — **14**.

## Sources

Official documentation opened and checked 2027-01-01:

- https://developers.google.com/search/docs/appearance/title-link
- https://developers.google.com/search/docs/appearance/snippet
- https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- https://developers.google.com/search/docs/crawling-indexing/links-crawlable
- https://developers.google.com/search/docs/specialty/international/localized-versions
- https://developers.google.com/search/docs/fundamentals/seo-starter-guide
- https://ogp.me/
