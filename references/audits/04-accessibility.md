# Audit 04 — Accessibility (WCAG 2.2 AA)

**Role:** WCAG 2.2 AA accessibility specialist
**Report file:** `04-accessibility.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Sampled website pages (per the **Sampling** rule in `references/master-rules.md`) and interactive components, measured against **WCAG 2.2 Level AA**.

**Owner:** missing or poor alt text — audits 08 and 20 defer to this audit (see `references/master-rules.md`, Root-cause ownership).

## Inspect

- Color contrast
- Keyboard navigation (tab order, traps, operability)
- Focus visibility
- Semantic HTML
- Heading hierarchy
- Image alternative text
- Form labels and error identification
- Screen reader compatibility
- ARIA correctness (roles, states, names)
- Reduced motion
- Accessible dialogs (focus management, escape, labelling)

## Report requirements

- Identify the applicable WCAG criterion (e.g. 1.4.3, 2.4.7) for each finding.
- List affected pages, severity, and recommended corrections.
- Clearly distinguish automated findings (axe/lighthouse rules) from manual checks (keyboard, screen reader, zoom).
- Mark checks that could not be performed manually.

## Audit-specific limits

- Read-only: do not modify code or assets.
