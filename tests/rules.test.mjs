import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptPath, runNode, repoRoot } from './helpers.mjs';
import { validateRulesDoc, generateRuleIdsMarkdown } from '../scripts/generate-rule-ids.mjs';

const rulesDoc = JSON.parse(readFileSync(join(repoRoot, 'references', 'rules.json'), 'utf8'));

test('rules.json has valid, unique, sourced rules and no fixed title/description length rule', () => {
  const errors = validateRulesDoc(rulesDoc);
  assert.deepEqual(errors, []);
  assert.ok(rulesDoc.rules.length >= 20);
  for (const rule of rulesDoc.rules) {
    assert.ok(rule.title && rule.failCondition && rule.falsePositives);
    assert.ok(Array.isArray(rule.evidenceNeeded) && rule.evidenceNeeded.length > 0);
    assert.match(rule.sourceUrl, /^https?:\/\//);
    assert.match(rule.dateChecked, /^\d{4}-\d{2}-\d{2}$/);
  }
  const ids = rulesDoc.rules.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'rule IDs must be unique');
  const forbidden = rulesDoc.rules.filter((r) => /character\s*(limit|count)|max(imum)?\s*(title|description)\s*length/i.test(r.title + ' ' + r.failCondition));
  assert.deepEqual(forbidden.map((r) => r.id), [], 'no fixed title/description character limit rule is allowed');
  for (const audit of ['07', '08', '12', '13']) {
    assert.ok(rulesDoc.rules.some((r) => r.audit === audit), `audit ${audit} has rules`);
  }
});

test('references/rule-ids.md is generated from rules.json (--check passes and content matches)', async () => {
  const check = await runNode([scriptPath('generate-rule-ids.mjs'), '--check']);
  assert.equal(check.code, 0, check.stdout + check.stderr);
  const onDisk = readFileSync(join(repoRoot, 'references', 'rule-ids.md'), 'utf8');
  assert.equal(onDisk, generateRuleIdsMarkdown(rulesDoc));
  for (const rule of rulesDoc.rules) {
    assert.ok(onDisk.includes('`' + rule.id + '`'), `rule-ids.md lists ${rule.id}`);
  }
});

test('audits 07, 08, 12 and 13 match rules.json, required sections, 300-700 words, and sources', () => {
  const files = {
    '07': '07-technical-seo.md',
    '08': '08-on-page-seo.md',
    '12': '12-internal-links.md',
    '13': '13-schema.md',
  };
  const requiredSections = [
    '## Applies when / Not applicable when',
    '## Inputs needed',
    '## Run',
    '## Checks',
    '## False positives',
    '## Owned by another audit',
    '## Sources',
  ];
  const requiredColumns = '| Rule ID | Check | How to measure | Fails when | Severity | Scripted, Manual or Judgment |';
  for (const [audit, file] of Object.entries(files)) {
    const text = readFileSync(join(repoRoot, 'references', 'audits', file), 'utf8');
    const wordCount = text.trim().split(/\s+/).length;
    assert.ok(wordCount >= 300 && wordCount <= 700, `${file} word count ${wordCount} must be 300-700`);
    for (const section of requiredSections) assert.ok(text.includes(section), `${file} missing ${section}`);
    assert.ok(text.includes(requiredColumns), `${file} missing checks table header`);
    for (const rule of rulesDoc.rules.filter((r) => r.audit === audit)) {
      assert.ok(text.includes(rule.id), `${file} documents ${rule.id}`);
    }
    assert.match(text, /2027-01-01/, `${file} records date checked`);
    assert.match(text, /https:\/\/developers\.google\.com\/search\//, `${file} cites official documentation`);
    assert.match(text, /analyze\.mjs/, `${file} runs analyze.mjs`);
  }
});
