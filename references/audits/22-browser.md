# Audit 22 — Cross-Browser Compatibility

**Role:** Cross-browser QA specialist
**Report file:** `22-browser.md` in the report folder (default `audit-reports/`)
**Read first:** `references/master-rules.md`, `references/finding-template.md`

## Run first (optional script, needs Playwright + installed Chrome/Edge)

```
node scripts/browser.mjs <url> --out <report folder>/evidence [--tools <tools folder>]
```

`evidence/browser.json` → `settings.browser` names the one browser that really ran (`chrome` or `edge`). It checks layout/overflow and console errors at audit-03 viewports. Other browsers that did not run are **Not tested** — this audit may name only browsers that actually ran. Missing package exits 2 with the exact install command; ask the owner first; never download a browser. **Fallback:** use your own browser runs and record the exact browser/version per page; anything not run stays **Not tested** under **Tests not performed**.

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
