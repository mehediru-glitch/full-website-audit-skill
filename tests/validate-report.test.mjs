import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, repoRoot } from './helpers.mjs';

function findingBlock({
  id = 'A07-001',
  ruleId = 'R07-MANUAL-EXAMPLE',
  severity = 'P2 — Medium',
  confidence = 'Confirmed',
  status = 'Open',
  affected = 'https://example.com/a',
  file = 'src/app.php:10',
  problem = 'Something is wrong.',
  evidence = '`curl` output.',
} = {}) {
  return `### ${id} — Example issue

- **Audit category:** 07 — Technical SEO
- **Rule ID:** ${ruleId}
- **Affected page / URL:** ${affected}
- **File path / line:** \`${file}\`
- **Severity:** ${severity}
- **Confidence:** ${confidence}
- **Status:** ${status}
- **Problem:** ${problem}
- **Evidence:** ${evidence}
- **Impact:** Users affected.
- **Recommended fix:** Fix it.
- **Verification method:** Re-run the check.
`;
}

function makeReport({
  findings = [findingBlock()],
  counts = { P0: 0, P1: 0, P2: 1, P3: 0 },
  fixLogRows = [],
  extra = '',
  verdict = null,
} = {}) {
  const verdictLine = verdict ?? `Verdict: ${counts.P0} critical, ${counts.P1} high, ${counts.P2} medium, ${counts.P3} low finding(s).`;
  const rows = findings
    .map((block) => {
      const id = /### (A\d{2}-\d{3})/.exec(block)[1];
      const sev = /\*\*Severity:\*\*\s*(P[0-3])/.exec(block);
      return `| ${id} | ${sev ? sev[1] : 'P2'} | Example | \`src/app.php:10\` | Low |`;
    })
    .join('\n');
  const fixLogSection = fixLogRows.length
    ? `\n## Fix log\n\n| Finding | Status | Change (file:line) | Verification evidence | Re-audit result |\n|---------|--------|--------------------|-----------------------|-----------------|\n${fixLogRows.join('\n')}\n`
    : '';
  return `# Audit 07 — Technical SEO

> **Status:** Complete
> **Audited:** 2026-01-01 · **Target:** \`./site\` · https://example.com
> **Auditor:** test

## Executive summary

Example summary. ${verdictLine}

| Severity | Count |
|----------|-------|
| P0 Critical | ${counts.P0} |
| P1 High | ${counts.P1} |
| P2 Medium | ${counts.P2} |
| P3 Low | ${counts.P3} |

**Findings index**

| ID | Severity | Title | Affected URL / file | Fix effort |
|----|----------|-------|---------------------|------------|
${rows}

## Scope & coverage

- **Pages / URLs inspected:** checked 1 of 1 URLs (single page)
- **Templates / files inspected:** \`src/app.php\`
- **Access used:** none
- **Known gaps:** none

## Complete findings

**P0 — Critical**

None.

${findings.join('\n')}

## Tests performed

- Checked the page.

## Tests not performed

- None.

## Prioritized repair roadmap

| Order | Finding | Severity | Fix effort | Expected impact | Depends on |
|-------|---------|----------|------------|-----------------|------------|
| 1 | A07-001 | P2 | Low | Example | none |
${fixLogSection}${extra}`;
}

async function runValidator(out, name, content) {
  const file = join(out, name);
  writeFileSync(file, content, 'utf8');
  return runNode([scriptPath('validate-report.mjs'), file]);
}

test('corrected examples/sample-report.md passes validation', async () => {
  const result = await runNode([scriptPath('validate-report.mjs'), join(repoRoot, 'examples', 'sample-report.md')]);
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^OK /);
  assert.match(result.stdout, /4 finding\(s\), 0 error\(s\)/);
});

test('the original sample report from bd3aa64 fails and lists its real errors', async () => {
  const show = spawnSync('git', ['show', 'bd3aa64:examples/sample-report.md'], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(show.status, 0, show.stderr);
  const out = makeTempDir();
  const file = join(out, 'old-sample.md');
  writeFileSync(file, show.stdout, 'utf8');
  const result = await runNode([scriptPath('validate-report.mjs'), file]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^FAIL /);
  assert.match(result.stdout, /Missing header field: \*\*Status:\*\*/);
  assert.match(result.stdout, /Missing header field: \*\*Target:\*\*/);
  assert.match(result.stdout, /Missing \*\*Findings index\*\*/);
  assert.match(result.stdout, /Scope & coverage must report "checked X of Y"/);
  assert.match(result.stdout, /Repair roadmap table is missing the "Depends on" column/);
  assert.match(result.stdout, /does not match Fix log status "verified"/);
  assert.match(result.stdout, /Verdict says 1 critical but findings have 0 P0/);
  assert.match(result.stdout, /WARN: Non-sequential finding IDs/);
});

test('validator compares verdict counts with findings and requires a valid Rule ID', async () => {
  const out = makeTempDir();

  const verdictMismatch = await runValidator(
    out,
    'verdict-mismatch.md',
    makeReport({ verdict: 'Verdict: 0 critical, 2 high, 2 medium, 0 low finding(s).' })
  );
  assert.equal(verdictMismatch.code, 1);
  assert.match(verdictMismatch.stdout, /Verdict says 2 high but findings have 0 P1/);
  assert.match(verdictMismatch.stdout, /Verdict says 2 medium but findings have 1 P2/);

  const verdictMatch = await runValidator(out, 'verdict-match.md', makeReport());
  assert.equal(verdictMatch.code, 0, verdictMatch.stdout);

  const missingRule = await runValidator(
    out,
    'missing-rule.md',
    makeReport({ findings: [findingBlock().replace('- **Rule ID:** R07-MANUAL-EXAMPLE\n', '')] })
  );
  assert.equal(missingRule.code, 1);
  assert.match(missingRule.stdout, /missing field \*\*Rule ID:\*\*/);

  const badRule = await runValidator(
    out,
    'bad-rule.md',
    makeReport({ findings: [findingBlock({ ruleId: 'R08-SOFT404' })] })
  );
  assert.equal(badRule.code, 1);
  assert.match(badRule.stdout, /Rule ID R08-SOFT404 does not match audit 07/);

  const manualRule = await runValidator(
    out,
    'manual-rule.md',
    makeReport({ findings: [findingBlock({ ruleId: 'R07-MANUAL-CANONICAL-MISSING' })] })
  );
  assert.equal(manualRule.code, 0, manualRule.stdout);

  const malformedRule = await runValidator(
    out,
    'malformed-rule.md',
    makeReport({ findings: [findingBlock({ ruleId: 'R07-manual bad' })] })
  );
  assert.equal(malformedRule.code, 1);
  assert.match(malformedRule.stdout, /invalid Rule ID/);
});

test('validator fails on duplicates, bad values, count mismatch, placeholders, assumption P0/P1, verified without fix row', async () => {
  const out = makeTempDir();

  const duplicate = await runValidator(
    out,
    'duplicate.md',
    makeReport({ findings: [findingBlock(), findingBlock()], counts: { P0: 0, P1: 0, P2: 2, P3: 0 } })
  );
  assert.equal(duplicate.code, 1);
  assert.match(duplicate.stdout, /Duplicate finding ID A07-001/);

  const badSeverity = await runValidator(
    out,
    'bad-sev.md',
    makeReport({ findings: [findingBlock({ severity: 'High — P9' })] })
  );
  assert.equal(badSeverity.code, 1);
  assert.match(badSeverity.stdout, /invalid severity/);

  const badStatus = await runValidator(
    out,
    'bad-status.md',
    makeReport({ findings: [findingBlock({ status: 'Closed-ish' })] })
  );
  assert.equal(badStatus.code, 1);
  assert.match(badStatus.stdout, /invalid status/);

  const badCount = await runValidator(
    out,
    'bad-count.md',
    makeReport({ findings: [findingBlock()], counts: { P0: 0, P1: 1, P2: 0, P3: 0 } })
  );
  assert.equal(badCount.code, 1);
  assert.match(badCount.stdout, /P1 summary count 1 does not match 0 finding\(s\)/);
  assert.match(badCount.stdout, /P2 summary count 0 does not match 1 finding\(s\)/);

  const placeholder = await runValidator(
    out,
    'placeholder.md',
    makeReport({ findings: [findingBlock({ problem: 'Broken on <page URL> template.' })] })
  );
  assert.equal(placeholder.code, 1);
  assert.match(placeholder.stdout, /Placeholder left at line/);
  assert.match(placeholder.stdout, /<page URL>/);

  const assumption = await runValidator(
    out,
    'assumption.md',
    makeReport({
      findings: [findingBlock({ severity: 'P1 — High', confidence: 'Assumption' })],
      counts: { P0: 0, P1: 1, P2: 0, P3: 0 },
    })
  );
  assert.equal(assumption.code, 1);
  assert.match(assumption.stdout, /P1 cannot be marked Assumption/);

  const verifiedNoLog = await runValidator(
    out,
    'verified-no-log.md',
    makeReport({ findings: [findingBlock({ status: 'Verified' })] })
  );
  assert.equal(verifiedNoLog.code, 1);
  assert.match(verifiedNoLog.stdout, /status Verified has no matching Verified row in Fix log/);

  const verifiedWithLog = await runValidator(
    out,
    'verified-with-log.md',
    makeReport({
      findings: [findingBlock({ status: 'Verified' })],
      fixLogRows: ['| A07-001 | Verified | `src/app.php:10` | curl output | re-audit OK |'],
    })
  );
  assert.equal(verifiedWithLog.code, 0, verifiedWithLog.stdout);

  const statusMismatch = await runValidator(
    out,
    'mismatch.md',
    makeReport({
      findings: [findingBlock({ status: 'Open' })],
      fixLogRows: ['| A07-001 | Verified | `src/app.php:10` | curl output | re-audit OK |'],
    })
  );
  assert.equal(statusMismatch.code, 1);
  assert.match(statusMismatch.stdout, /does not match Fix log status/);
});

test('validator flags likely secrets without printing their value', async () => {
  const out = makeTempDir();
  const aws = 'AKIAABCDEFGHIJKLMNOP';
  const generic = 'supersecretvalue123';
  const content = makeReport({
    extra: `\nNotes: key ${aws} leaked;\nconfig: password=${generic}\n`,
  });
  const result = await runValidator(out, 'secret.md', content);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /Likely secret at line \d+ \(AWS access key\)/);
  assert.match(result.stdout, /Likely secret at line \d+ \(password\/secret assignment\)/);
  assert.ok(!result.stdout.includes(aws), 'secret value must not be printed');
  assert.ok(!result.stdout.includes(generic), 'secret value must not be printed');
  assert.ok(!result.stdout.includes(content.split('\n').find((l) => l.includes(aws))));
});

test('gaps are warnings not failures, and headings inside code fences are ignored', async () => {
  const out = makeTempDir();
  const content = makeReport({
    findings: [
      findingBlock({ id: 'A07-001', status: 'Open' }),
      findingBlock({ id: 'A07-003', severity: 'P2 — Medium', status: 'Open' }),
    ],
    counts: { P0: 0, P1: 0, P2: 2, P3: 0 },
    extra: '\n```markdown\n## Fake section heading\n### A07-099 — Fake finding inside a code block\n- **Severity:** P9\n```\n',
  });
  const result = await runValidator(out, 'gap.md', content);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /^OK /);
  assert.match(result.stdout, /WARN: Non-sequential finding IDs/);
  assert.match(result.stdout, /2 finding\(s\), 0 error\(s\), 1 warning\(s\)/);
});

test('validator help and error exit codes', async () => {
  const help = await runNode([scriptPath('validate-report.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /validate-report\.mjs/);
  const missing = await runNode([scriptPath('validate-report.mjs'), 'no-such-file.md']);
  assert.equal(missing.code, 2);
  const usage = await runNode([scriptPath('validate-report.mjs')]);
  assert.equal(usage.code, 2);
});
