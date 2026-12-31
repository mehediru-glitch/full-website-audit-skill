# Audit 14 — Core Web Vitals

**Role:** Web performance specialist
**Report file:** `audit-reports/14-core-web-vitals.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Representative templates and important website pages (homepage, primary landing/service pages, content template, app/tool pages). Measure real pages with available tools (e.g. Lighthouse, Playwright, CrUX/field data if provided).

## Measure

- LCP (Largest Contentful Paint)
- INP (Interaction to Next Paint)
- CLS (Cumulative Layout Shift)
- TTFB (Time to First Byte)
- FCP (First Contentful Paint)
- TBT as a laboratory diagnostic (not a Core Web Vital)

**Measurement limits:** a normal Lighthouse page-load run cannot measure INP — INP requires field data or a scripted interaction (e.g. a Playwright interaction trace). TBT is only a laboratory hint; it is not INP and not a Core Web Vital.

## Investigate

- Render-blocking resources
- Hero images
- Fonts
- Layout shifts
- Long JavaScript tasks
- Server response time
- Third-party scripts

## Report requirements

- Use actual measurements; include the tool/version, page URL, device/throttling profile, and date.
- Separate **field data** from **laboratory results**.
- Report bottlenecks with prioritized fixes and expected metric impact.

## Audit-specific limits

- Never fabricate performance scores or field data. If only lab data is available, say field data was unavailable.
- Read-only: do not modify code or assets.
