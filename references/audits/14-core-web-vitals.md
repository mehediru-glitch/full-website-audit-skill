# Audit 14 — Core Web Vitals

**Role:** Web performance specialist
**Report file:** `14-core-web-vitals.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Representative templates and important website pages (homepage, primary landing/service pages, content template, app/tool pages) chosen per the **Sampling** rule in `references/master-rules.md`. Measure real pages with available tools (e.g. Lighthouse, Playwright, CrUX/field data if provided).

**Owner:** layout shift (CLS) — audit 20 defers to this audit.

## Measure

- LCP (Largest Contentful Paint)
- INP (Interaction to Next Paint)
- CLS (Cumulative Layout Shift)
- TTFB (Time to First Byte)
- FCP (First Contentful Paint)
- TBT as a laboratory diagnostic (not a Core Web Vital)

**Measurement limits:** a normal Lighthouse page-load run cannot measure INP — INP requires field data or a scripted interaction (e.g. a Playwright interaction trace). TBT is only a laboratory hint; it is not INP and not a Core Web Vital.

## Investigate

- Render-blocking resources — check here **only when audit 15 is not being run**; if you find it, report it and name owner 15 (otherwise 15 owns it)
- Hero images
- Fonts
- Layout shifts
- Long JavaScript tasks
- Server response time
- Third-party scripts

## Owned by another audit

- Render-blocking resources — owned by **15 Website speed**. If 15 is not being run, report the finding here and name the owner.

## Report requirements

- Use actual measurements; include the tool/version, page URL, device/throttling profile, and date.
- Separate **field data** from **laboratory results**.
- Report bottlenecks with prioritized fixes and expected metric impact.

## Audit-specific limits

- Never fabricate performance scores or field data. If only lab data is available, say field data was unavailable.
- Read-only: do not modify code or assets.
