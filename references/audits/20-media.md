# Audit 20 — Image and Media Optimization

**Role:** Digital media optimization specialist
**Report file:** `20-media.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Images, icons, videos, and media assets on sampled pages (per the **Sampling** rule in `references/master-rules.md`).

**Source files (not URLs):** follow `references/master-rules.md` → Source files — run tools on all asset files, manually review by risk first (hero/largest and most-changed files), and report `tools: X of Y files, manual: X of Y files`.

## Check

- File sizes
- Image dimensions vs rendered dimensions
- Image quality
- WebP and AVIF opportunities
- Responsive images (`srcset`/`sizes`, `<picture>`)
- Lazy loading
- Hero image priority (`fetchpriority`, preload)
- Missing or poor alt text — check here **only when audit 04 is not being run**; report it and name owner 04
- Broken media
- Duplicate assets
- Video loading behavior (poster, preload, autoplay, streaming)
- Layout shifts caused by media — check here **only when audit 14 is not being run**; report it and name owner 14

## Owned by another audit

- Missing or poor alt text — owned by **04 Accessibility**. If 04 is not being run, report the finding here and name the owner.
- Layout shifts caused by media — owned by **14 Core Web Vitals**. If 14 is not being run, report the finding here and name the owner.

## Report requirements

- Provide asset-level findings (URL/path, size, dimensions, format) and recommended optimization.
- Recommend optimizations without unnecessary quality loss; estimate savings where measurable.
- Note media that could not be fetched or decoded.

## Audit-specific limits

- Read-only: do not modify files outside the report folder.
