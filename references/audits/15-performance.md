# Audit 15 — Website Speed

**Role:** Senior web performance engineer
**Report file:** `15-performance.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional scripts, Node.js 20+)

```
node scripts/crawl.mjs <url> --out <report folder>/evidence
node scripts/lighthouse.mjs <url> --out <report folder>/evidence [--tools <tools folder>]
```

`crawl.json` gives `ttfbMs`, `bytes`, response headers (caching/compression) and asset sizing per page; `lighthouse.json` gives lab LCP/CLS/TBT/FCP/TTFB medians across 3 runs (5 if unstable; unstable needs >20% spread AND our absolute minimum range and describes the measurement, not the website; it is never a finding or exit 1; still unstable = not tested: unstable lab environment; failed runs stay failed; no INP). Never run tests or heavy jobs at the same time. Missing optional tools exit 2 with the install command - ask the owner before installing. **Fallback without scripts:** measure TTFB/sizes with your HTTP client and record timing evidence; missing checks go under **Tests not performed**.

## Scope

Loading speed for sampled pages of every major page type (per the **Sampling** rule in `references/master-rules.md`), measured against actual server/page responses where available.

**Owner:** render-blocking resources — audits 14 and 19 defer to this audit.

## Inspect

- Server response time (TTFB), for any stack — PHP, Node.js, Python, or static/CDN edge
- Render-blocking resources (CSS/JS blocking first paint)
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
