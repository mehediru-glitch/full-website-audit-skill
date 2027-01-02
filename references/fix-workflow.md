# Fix Workflow (approval-gated)

Fixes run only after an audit report exists and the user explicitly approves findings. Keep every change minimal, verifiable, and reversible.

## Preconditions

- A report exists in the report folder (default `audit-reports/`) with finding IDs (e.g. `A07-001`) and verification methods.
- The user names the findings to fix, or an explicit scope (e.g. "all P1 in audit 07"). "Fix everything" means all **Open** findings — confirm scope before editing.
- Record the baseline first: `git status` and current commit, or a copy of each file you will touch (for rollback without git).

## Triage first

| Finding type | Action |
|---|---|
| Fixable in the repo (code, template, CSS, config, content file) | Apply the fix |
| Needs external access or an owner decision (DNS, Search Console, hosting, production data, credentials, legal/business strategy) | Mark **Blocked**; state exactly what the owner must do — do not attempt |
| Needs a schema/data migration or a new dependency | Stop and ask before changing |

## Fix pass

1. Order by severity (P0 → P3); group edits by file to avoid repeated rewrites.
2. For each finding: read the referenced file and lines, apply the smallest change that resolves the finding, and match the project's existing conventions and style.
3. Do not refactor unrelated code, reformat files, or fix unapproved findings you notice — add them to the report as new Open findings instead.
4. Never delete user files or data. Never hardcode secrets. Never weaken access controls, validation, or tests just to make a check pass.
5. Verify with the finding's **Verification method** and run the project's lint/typecheck/tests. Capture the exact commands and output as evidence.
6. If verification fails: revert that change to baseline and mark the finding **Reopened** or **Blocked** with what failed. Never claim a fix without verification.
7. If verification cannot run (missing environment/access): mark **Fixed – unverified** and say why.

## Update the report and re-audit

- Update each fixed finding's **Status** in its report.
- Append a row to the report's **Fix log**: finding ID, status, files changed (file:line), verification evidence, re-audit result.
- Re-run the relevant audit checklist over the affected scope only. Mark **Verified** only when the original evidence is gone and no regression appears.
- If a fix causes a new problem, record it as a new Open finding with evidence.

## Final response to the user

- What changed (`file:line`) and which findings are **Verified**, **Fixed – unverified**, **Blocked**, or **Reopened**
- Verification commands and their results
- Rollback path (`git diff`/`git revert`, or the reverse change for files not under git)
- Anything still open or needing owner action
