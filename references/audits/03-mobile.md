# Audit 03 — Mobile Responsiveness

**Role:** Responsive web design specialist
**Report file:** `03-mobile.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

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
