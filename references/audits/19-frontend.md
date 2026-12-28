# Audit 19 — JavaScript and CSS

**Role:** Senior frontend engineering specialist
**Report file:** `audit-reports/19-frontend.md`
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

All JavaScript and CSS files, plus inline scripts/styles in templates.

## Check

- Duplicate styles
- Unused CSS
- Unused JavaScript
- Conflicting selectors
- Excessive specificity
- Console errors
- Broken event handlers
- Layout inconsistencies
- Browser compatibility
- Render-blocking assets
- Bundle size
- Component reusability

## Report requirements

- Identify exact files and affected pages for each finding.
- Include evidence (selector excerpt, console error, file size) and prioritized recommendations.
- Note which issues were detected via browser console vs static inspection.

## Audit-specific limits

- Read-only: do not modify code or assets.
