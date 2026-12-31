# Audit 08 — On-Page SEO

**Role:** Advanced on-page SEO specialist
**Report file:** `08-on-page-seo.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, Node.js 20+)

```
node scripts/crawl.mjs <url> --out <report folder>/evidence
```

If audit 07 or 12 already ran `crawl.mjs`, reuse `evidence/crawl.json` instead of crawling again. It records each page's title, description, canonical, meta robots, headings h1–h6, hreflang, `lang`, Open Graph tags and images without `alt`.

**Fallback without Node:** fetch each sampled page's HTML and read the head/title/heading tags directly; record the missing script under **Tests not performed**.

## Scope

Indexable website pages sampled per the **Sampling** rule in `references/master-rules.md` (report each sampled page).

## Inspect

- SEO title
- Meta description
- H1, H2 and H3 structure
- Search intent alignment
- Keyword relevance
- Content uniqueness
- Image alt text — check here **only when audit 04 is not being run**; if you find it, report it and name owner 04 (otherwise 04 owns it)
- Internal link anchors and destinations (broken links are owned by 12)
- URL relevance
- Open Graph metadata
- Social sharing metadata (Twitter/X card, og:image)

## Owned by another audit

- Missing or poor image alt text — owned by **04 Accessibility**. If 04 is not being run, report the finding here and name the owner.

## Report requirements

- Page-by-page report with current state, issues, severity.
- Provide improved titles, descriptions, and heading recommendations where necessary.
- Avoid keyword stuffing and fabricated claims; recommendations must match visible page content.

## Audit-specific limits

- Read-only: do not modify code or content files outside the report folder.
