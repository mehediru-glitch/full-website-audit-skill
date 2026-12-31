# Audit 15 — Website Speed

**Role:** Senior web performance engineer
**Report file:** `audit-reports/15-performance.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Loading speed for every major page type, measured against actual server/page responses where available.

## Inspect

- Server response time (TTFB), for any stack — PHP, Node.js, Python, or static/CDN edge
- Asset loading (waterfall/order)
- CSS and JavaScript size
- Image loading
- Font loading
- Caching (HTTP headers, page cache, object cache)
- Compression (gzip/brotli)
- Lazy loading
- Third-party requests
- Unnecessary network requests
- Server-side rendering behavior

## Report requirements

- Identify the root cause of each slow page, not just the symptom.
- Provide measured evidence (timing, size, request count), estimated impact, and implementation recommendations.
- Distinguish server-side from client-side causes.

## Audit-specific limits

- Read-only: do not modify code, server config, or assets.
