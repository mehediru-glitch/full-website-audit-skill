# Audit 04 — Accessibility (WCAG 2.2 AA)

**Role:** WCAG 2.2 AA accessibility specialist
**Report file:** `audit-reports/04-accessibility.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

All website pages and interactive components, measured against **WCAG 2.2 Level AA**.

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
