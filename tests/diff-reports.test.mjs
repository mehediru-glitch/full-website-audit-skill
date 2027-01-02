import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, makeTempDir } from './helpers.mjs';

const OLD = {
  audit: '07',
  findings: [
    { id: 'A07-001', ruleId: 'R07-SOFT404', urlPattern: '/product/{slug}', title: 'soft404', severity: 'P1', status: 'Open' },
    { id: 'A07-002', ruleId: 'R07-REDIRECT-CHAIN', url: 'https://example.com/services/', title: 'chain', severity: 'P1', status: 'Verified' },
    { id: 'A07-003', ruleId: 'R07-STATUS-4XX', file: 'src/app.php:99', title: '4xx', severity: 'P2', status: 'Verified' },
    { id: 'A07-004', ruleId: 'R07-REDIRECT-OFFSITE', url: 'https://example.com/off', title: 'offsite', severity: 'P2', status: 'Open' },
    { id: 'A07-005', ruleId: 'R07-SITEMAP-ORPHAN', url: 'https://example.com/old-page', title: 'orphan', severity: 'P3', status: 'Verified' },
  ],
};

const NEW = {
  audit: '07',
  checkedUrls: ['https://example.com/services', 'https://example.com/old-page'],
  checkedFiles: ['src/app.php'],
  findings: [
    { id: 'A07-004', ruleId: 'R07-SOFT404', urlPattern: '/product/{slug}', title: 'soft404', severity: 'P1', status: 'Open' },
    { id: 'A07-002', ruleId: 'R07-REDIRECT-CHAIN', url: 'https://example.com/services', title: 'chain', severity: 'P1', status: 'Reopened' },
    { id: 'A07-009', ruleId: 'R07-STATUS-4XX', file: 'src/app.php:12', title: '4xx', severity: 'P2', status: 'Verified' },
    { id: 'A07-010', ruleId: 'R07-SOFT404', urlPattern: '/category/{slug}', title: 'soft404 category', severity: 'P2', status: 'Open' },
  ],
};

test('diff-reports groups findings by fingerprint and distinguishes verified-fixed from not-checked', async () => {
  const out = makeTempDir();
  const oldFile = join(out, 'old.json');
  const newFile = join(out, 'new.json');
  writeFileSync(oldFile, JSON.stringify(OLD), 'utf8');
  writeFileSync(newFile, JSON.stringify(NEW), 'utf8');
  const result = await runNode([scriptPath('diff-reports.mjs'), oldFile, newFile, '--json']);
  assert.equal(result.code, 1, 'regressions present -> exit 1');
  const groups = JSON.parse(result.stdout);

  assert.deepEqual(
    groups.new.map((g) => g.fingerprint),
    ['R07-SOFT404::/category/{slug}']
  );
  assert.deepEqual(
    groups.unchanged.map((g) => g.fingerprint).sort(),
    ['R07-SOFT404::/product/{slug}', 'R07-STATUS-4XX::src/app.php'].sort()
  );
  assert.deepEqual(
    groups.regressed.map((g) => g.fingerprint),
    ['R07-REDIRECT-CHAIN::example.com/services']
  );
  assert.deepEqual(
    groups.noLongerFound.map((g) => g.fingerprint).sort(),
    ['R07-REDIRECT-OFFSITE::example.com/off', 'R07-SITEMAP-ORPHAN::example.com/old-page'].sort()
  );
  assert.deepEqual(
    groups.verifiedFixed.map((g) => g.fingerprint),
    ['R07-SITEMAP-ORPHAN::example.com/old-page']
  );
  assert.deepEqual(
    groups.notChecked.map((g) => g.fingerprint),
    ['R07-REDIRECT-OFFSITE::example.com/off']
  );

  const text = await runNode([scriptPath('diff-reports.mjs'), oldFile, newFile]);
  assert.equal(text.code, 1);
  assert.match(text.stdout, /no longer found: 2 \(verified fixed: 1, not checked in new run: 1\)/);
  assert.match(text.stdout, /regressed: 1/);
  assert.match(text.stdout, /new: 1/);
});

test('diff-reports returns exit 0 when there are no regressions and supports --help', async () => {
  const out = makeTempDir();
  const oldFile = join(out, 'old.json');
  const newFile = join(out, 'new.json');
  writeFileSync(oldFile, JSON.stringify(OLD), 'utf8');
  writeFileSync(newFile, JSON.stringify(OLD), 'utf8');
  const same = await runNode([scriptPath('diff-reports.mjs'), oldFile, newFile]);
  assert.equal(same.code, 0, same.stderr);
  assert.match(same.stdout, /unchanged: 5/);
  assert.match(same.stdout, /regressed: 0/);

  const help = await runNode([scriptPath('diff-reports.mjs'), '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /diff-reports\.mjs/);

  const bad = await runNode([scriptPath('diff-reports.mjs'), oldFile, join(out, 'missing.json')]);
  assert.equal(bad.code, 2);
});
