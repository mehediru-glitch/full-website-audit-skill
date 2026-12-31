# Audit 22 — Cross-Browser Compatibility

**Role:** Cross-browser QA specialist
**Report file:** `22-browser.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Scope

Test important website pages and workflows using available browsers:

- Chrome
- Firefox
- Edge
- Safari, when available
- Android browsers (Chrome Android, Samsung Internet)
- iOS Safari, when available

## Check

- Layout
- Fonts
- Forms
- JavaScript behavior
- Navigation
- Media playback
- Modals
- Responsive behavior
- Browser-specific rendering

## Report requirements

- Report the **actual tested browsers and versions** (user agent / Playwright profile).
- Clearly mark unavailable browser tests as **Not tested** — never imply coverage you did not have.
- For each issue: URL, browser/version, viewport, evidence, and severity.

## Audit-specific limits

- Read-only: do not modify code or assets.
