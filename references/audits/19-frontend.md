# Audit 19 — JavaScript and CSS

**Role:** Senior frontend engineering specialist
**Report file:** `19-frontend.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

JavaScript and CSS files used by sampled pages (per the **Sampling** rule in `references/master-rules.md`), plus inline scripts/styles in templates.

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
- Bundle size
- Component reusability

## Owned by another audit

- Render-blocking assets — owned by **15 Website speed**. If 15 is not being run, report the finding here and name the owner.

## Report requirements

- Identify exact files and affected pages for each finding.
- Include evidence (selector excerpt, console error, file size) and prioritized recommendations.
- Note which issues were detected via browser console vs static inspection.

## Audit-specific limits

- Read-only: do not modify code or assets.
