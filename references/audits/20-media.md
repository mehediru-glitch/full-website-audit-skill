# Audit 20 — Image and Media Optimization

**Role:** Digital media optimization specialist
**Report file:** `audit-reports/20-media.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

All images, icons, videos, and media assets served by the site.

## Check

- File sizes
- Image dimensions vs rendered dimensions
- Image quality
- WebP and AVIF opportunities
- Responsive images (`srcset`/`sizes`, `<picture>`)
- Lazy loading
- Hero image priority (`fetchpriority`, preload)
- Missing alt text
- Broken media
- Duplicate assets
- Video loading behavior (poster, preload, autoplay, streaming)
- Layout shifts caused by media

## Report requirements

- Provide asset-level findings (URL/path, size, dimensions, format) and recommended optimization.
- Recommend optimizations without unnecessary quality loss; estimate savings where measurable.
- Note media that could not be fetched or decoded.

## Audit-specific limits

- Read-only: do not modify files.
