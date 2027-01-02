# Audit 03 — Mobile Responsiveness

**Role:** Responsive web design specialist
**Report file:** `03-mobile.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, needs Playwright + installed Chrome/Edge)

From the skill folder (after `crawl.mjs` wrote `evidence/crawl.json`):

```
node scripts/browser.mjs <url> --out <report folder>/evidence [--tools <tools folder>]
```

Read `evidence/browser.json`: per viewport `overflowPx` + `overflowCause`, `smallTargets` (marked *review* — WCAG 2.5.8 has exceptions), screenshots under `evidence/screenshots/` (may show private data). Missing packages exit 2 with the exact install command — ask the owner before installing; add `--tools <folder>` for an existing tools folder.

**Fallback without tools:** render each sampled page at the viewports with your browser/devtools or Playwright if already installed; measure `document.documentElement.scrollWidth - window.innerWidth`, record the causing element, screenshot, and note "rendering not available; source inspection only" when you cannot render. Record missing tools under **Tests not performed**.

## Scope

Sampled pages (per the **Sampling** rule in `references/master-rules.md`) at these viewport widths: **320, 375, 390, 414, 768, 1024, 1280, 1440 and 1920px**. Use actual browser rendering when available (e.g. Playwright); otherwise say rendering was not available and fall back to source inspection only.

## Inspect

- Horizontal scrolling
- Overflow and overlapping elements
- Mobile navigation (open/close, reachability, menu depth)
- Text readability (size, line length, zoom)
- Touch target sizes
- Responsive images
- Forms and tables
- Modals and dropdowns
- Mobile loading experience

## Report requirements

- Every issue needs: URL, viewport width, evidence (measurement or render result), file path, and recommended fix.
- Note which viewports/pages were actually rendered vs inspected statically.

## Audit-specific limits

- Read-only: do not modify code or assets.
