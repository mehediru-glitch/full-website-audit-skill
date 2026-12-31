import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir, repoRoot, readJson } from './helpers.mjs';

const SEV_LABEL = { P0: 'P0 — Critical', P1: 'P1 — High', P2: 'P2 — Medium', P3: 'P3 — Low' };

function block({
  id = 'A07-001',
  ruleId = 'R07-MANUAL-EXAMPLE',
  severity = 'P2',
  confidence = 'Confirmed',
  status = 'Open',
  url = null,
  file = null,
  line = 10,
  evidence = 'Checked with curl.',
} = {}) {
  const affected = url ? `${url} — checked` : 'None';
  return `### ${id} — Example finding ${id}

- **Audit category:** 07 — Technical SEO
- **Rule ID:** ${ruleId}
- **Affected page / URL:** ${affected}
- **File path / line:** ${file ? `\`${file}:${line}\`` : 'None'}
- **Severity:** ${SEV_LABEL[severity]}
- **Confidence:** ${confidence}
- **Status:** ${status}
- **Problem:** Example problem for ${id}.
- **Evidence:** ${evidence}
- **Impact:** Example impact.
- **Recommended fix:** Example fix.
- **Verification method:** Example verification.
`;
}

function makeReport({ findings, counts, scopeUrls = [], scopeFiles = [], fixLogRows = [], verdict = null } = {}) {
  if (!counts) {
    counts = { P0: 0, P1: 0, P2: 0, P3: 0 };
    for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  }
  const verdictLine =
    verdict ??
    `Verdict: ${counts.P0} critical, ${counts.P1} high, ${counts.P2} medium, ${counts.P3} low finding(s).`;
  const indexRows = findings
    .map((f) => `| ${f.id} | ${f.severity} | Example | \`${f.file || f.url || 'n/a'}\` | Low |`)
    .join('\n');
  const blocks = findings.map((f) => block(f)).join('\n');
  const fixLog = fixLogRows.length
    ? `\n## Fix log\n\n| Finding | Status | Change (file:line) | Verification evidence | Re-audit result |\n|---------|--------|--------------------|-----------------------|-----------------|\n${fixLogRows.join('\n')}\n`
    : '';
  const scopeLine = scopeUrls.length
    ? `https://example.com/ — ${scopeUrls.join(', ')}`
    : 'none listed';
  const scopeFilesLine = scopeFiles.length ? scopeFiles.map((f) => `\`${f}\``).join(', ') : 'none';
  const roadmapRow = findings.length
    ? `| 1 | ${findings[0].id} | ${findings[0].severity} | Low | Example | none |`
    : '| — | none | — | — | — | — |';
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
${indexRows}

## Scope & coverage

- **Pages / URLs inspected:** checked ${findings.length} of ${findings.length} URLs (${scopeLine})
- **Templates / files inspected:** ${scopeFilesLine}
- **Access used:** none
- **Known gaps:** none

## Complete findings

${blocks}

## Tests performed

- Example check.

## Tests not performed

- None.

## Prioritized repair roadmap

| Order | Finding | Severity | Fix effort | Expected impact | Depends on |
|-------|---------|----------|------------|-----------------|------------|
${roadmapRow}
${fixLog}`;
}

function checkAgainstSchema(finding, schema) {
  for (const key of schema.required) assert.ok(key in finding, `missing required schema key ${key}`);
  for (const key of Object.keys(finding)) {
    assert.ok(key in schema.properties, `unexpected schema key ${key}`);
  }
  assert.match(finding.id, new RegExp(schema.properties.id.pattern));
  assert.match(finding.ruleId, new RegExp(schema.properties.ruleId.pattern));
  assert.match(finding.fingerprint, new RegExp(schema.properties.fingerprint.pattern));
  assert.ok(schema.properties.severity.enum.includes(finding.severity));
  assert.ok(schema.properties.confidence.enum.includes(finding.confidence));
  assert.ok(schema.properties.status.enum.includes(finding.status));
}

test('report-to-json converts the sample report to schema-shaped JSON', async () => {
  const outDir = makeTempDir();
  const outFile = join(outDir, 'sample.json');
  const result = await runNode([scriptPath('report-to-json.mjs'), join(repoRoot, 'examples', 'sample-report.md'), '--out', outFile]);
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.ok(existsSync(outFile));
  const json = readJson(outFile);
  assert.equal(json.audit, '07');
  assert.ok(Array.isArray(json.checkedUrls));
  assert.ok(Array.isArray(json.checkedFiles));
  assert.ok(Array.isArray(json.checkedPatterns));
  assert.equal(json.findings.length, 4);
  const schema = JSON.parse(readFileSync(join(repoRoot, 'references', 'finding.schema.json'), 'utf8'));
  for (const f of json.findings) checkAgainstSchema(f, schema);
  assert.deepEqual(
    json.findings.map((f) => f.ruleId),
    ['R07-SOFT404', 'R07-REDIRECT-CHAIN', 'R07-MANUAL-CANONICAL-MISSING', 'R07-MANUAL-ROBOTS-LEGACY-SITEMAP']
  );
  const first = json.findings[0];
  assert.equal(first.id, 'A07-001');
  assert.equal(first.fingerprint, 'R07-SOFT404::example.com/product/unknown-slug');
  assert.equal(first.file, 'includes/router.php');
  assert.equal(first.line, 142);
  assert.ok(json.checkedUrls.includes('https://example.com/product/unknown-slug'));
  assert.ok(json.checkedFiles.includes('templates/pricing.php'));
});

test('full chain: report -> JSON -> diff-reports', async () => {
  const outDir = makeTempDir();
  const oldFindings = [
    { id: 'A07-001', ruleId: 'R07-SOFT404', severity: 'P1', url: 'https://example.com/old-page' },
    { id: 'A07-002', ruleId: 'R07-STATUS-4XX', severity: 'P2', file: 'src/app.php', line: 10, status: 'Verified' },
    { id: 'A07-003', ruleId: 'R07-REDIRECT-CHAIN', severity: 'P1', url: 'https://example.com/loop', status: 'Verified' },
  ];
  const oldMd = makeReport({
    findings: oldFindings,
    fixLogRows: [
      '| A07-002 | Verified | `src/app.php:10` | curl 404 fixed | re-audit OK |',
      '| A07-003 | Verified | `src/app.php:20` | single hop | re-audit OK |',
    ],
  });
  const newFindings = [
    { id: 'A07-009', ruleId: 'R07-STATUS-4XX', severity: 'P2', file: 'src/app.php', line: 55, status: 'Verified' },
    { id: 'A07-008', ruleId: 'R07-REDIRECT-CHAIN', severity: 'P1', url: 'https://example.com/loop/', status: 'Reopened' },
    { id: 'A07-010', ruleId: 'R07-MANUAL-NEW-CHECK', severity: 'P3', file: 'README.md', line: 1 },
  ];
  const newMd = makeReport({
    findings: newFindings,
    scopeUrls: ['https://example.com/old-page', 'https://example.com/loop/'],
    scopeFiles: ['src/app.php'],
    fixLogRows: ['| A07-009 | Verified | `src/app.php:55` | verified | re-audit OK |'],
  });
  const oldMdFile = join(outDir, 'old.md');
  const newMdFile = join(outDir, 'new.md');
  writeFileSync(oldMdFile, oldMd, 'utf8');
  writeFileSync(newMdFile, newMd, 'utf8');
  const oldJson = join(outDir, 'old.json');
  const newJson = join(outDir, 'new.json');

  const c1 = await runNode([scriptPath('report-to-json.mjs'), oldMdFile, '--out', oldJson]);
  assert.equal(c1.code, 0, c1.stdout + c1.stderr);
  const c2 = await runNode([scriptPath('report-to-json.mjs'), newMdFile, '--out', newJson]);
  assert.equal(c2.code, 0, c2.stdout + c2.stderr);

  const newJsonData = readJson(newJson);
  assert.ok(newJsonData.checkedUrls.includes('https://example.com/old-page'));
  assert.ok(newJsonData.checkedFiles.includes('src/app.php'));
  assert.deepEqual(newJsonData.findings.map((f) => f.ruleId).sort(), [
    'R07-MANUAL-NEW-CHECK',
    'R07-REDIRECT-CHAIN',
    'R07-STATUS-4XX',
  ]);

  const diff = await runNode([scriptPath('diff-reports.mjs'), oldJson, newJson, '--json']);
  assert.equal(diff.code, 1, 'regression present');
  const groups = JSON.parse(diff.stdout);
  assert.deepEqual(groups.new.map((g) => g.fingerprint), ['R07-MANUAL-NEW-CHECK::README.md']);
  assert.deepEqual(groups.noLongerFound.map((g) => g.fingerprint), ['R07-SOFT404::example.com/old-page']);
  assert.deepEqual(groups.verifiedFixed.map((g) => g.fingerprint), ['R07-SOFT404::example.com/old-page']);
  assert.deepEqual(groups.notChecked, []);
  assert.deepEqual(groups.unchanged.map((g) => g.fingerprint), ['R07-STATUS-4XX::src/app.php']);
  assert.deepEqual(groups.regressed.map((g) => g.fingerprint), ['R07-REDIRECT-CHAIN::example.com/loop']);
});

test('report-to-json rejects an invalid report and supports and --help / errors', async () => {
  const outDir = makeTempDir();
  const badMd = join(outDir, 'bad.md');
  writeFileSync(badMd, '# Not a report\n\nmissing everything', 'utf8');
  const badJson = join(outDir, 'bad.json');
  const bad = await runNode([scriptPath('report-to-json.mjs'), badMd, '--out', badJson]);
  assert.equal(bad.code, 1);
  assert.ok(!existsSync(badJson), 'invalid report must not produce JSON');
  assert.match(bad.stdout, /ERROR:/);

  const help = await runNode([scriptPath('report-to-json.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /report-to-json\.mjs/);

  const missing = await runNode([scriptPath('report-to-json.mjs'), join(outDir, 'nope.md')]);
  assert.equal(missing.code, 2);
});
