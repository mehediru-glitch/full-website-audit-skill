#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const RULES_PATH = join(ROOT, 'references', 'rules.json');
const OUT_PATH = join(ROOT, 'references', 'rule-ids.md');

const HELP = `generate-rule-ids.mjs — generate references/rule-ids.md from references/rules.json

Usage:
  node scripts/generate-rule-ids.mjs          Write references/rule-ids.md from rules.json
  node scripts/generate-rule-ids.mjs --check  Exit 1 if references/rule-ids.md is out of date
  node scripts/generate-rule-ids.mjs --help   Show this help
`;

export function validateRulesDoc(doc) {
  const errors = [];
  if (!doc || !Array.isArray(doc.rules)) return ['rules.json must contain a rules array'];
  const seen = new Set();
  for (const rule of doc.rules) {
    for (const field of [
      'id',
      'audit',
      'title',
      'type',
      'evidenceNeeded',
      'failCondition',
      'defaultSeverity',
      'falsePositives',
      'sourceUrl',
      'dateChecked',
    ]) {
      if (rule[field] === undefined || rule[field] === null || (Array.isArray(rule[field]) && rule[field].length === 0)) {
        errors.push(`${rule.id || '?'}: missing ${field}`);
      }
    }
    if (seen.has(rule.id)) errors.push(`${rule.id}: duplicate rule ID`);
    seen.add(rule.id);
    if (!/^R\d{2}-(?:MANUAL-[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*|[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)$/.test(rule.id || '')) {
      errors.push(`${rule.id}: invalid rule ID format`);
    }
    if ((rule.id || '').slice(1, 3) !== rule.audit) errors.push(`${rule.id}: audit prefix does not match audit ${rule.audit}`);
    if (rule.type === 'manual' && !(rule.id || '').includes('-MANUAL-')) errors.push(`${rule.id}: manual rule must use MANUAL- in its ID`);
    if (rule.type === 'scripted' && (rule.id || '').includes('-MANUAL-')) errors.push(`${rule.id}: scripted rule must not use MANUAL-`);
    if (!['scripted', 'manual'].includes(rule.type)) errors.push(`${rule.id}: type must be scripted or manual`);
    if (!/^P[0-3]$/.test(rule.defaultSeverity || '')) errors.push(`${rule.id}: defaultSeverity must be P0-P3`);
    if (!/^https?:\/\//.test(rule.sourceUrl || '')) errors.push(`${rule.id}: sourceUrl must be http(s)`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rule.dateChecked || '')) errors.push(`${rule.id}: dateChecked must be YYYY-MM-DD`);
  }
  return errors;
}

export function generateRuleIdsMarkdown(doc) {
  const errors = validateRulesDoc(doc);
  if (errors.length) throw new Error('Invalid rules.json: ' + errors.join('; '));
  const sorted = [...doc.rules].sort((a, b) => a.audit.localeCompare(b.audit) || a.id.localeCompare(b.id));
  const rows = sorted
    .map((r) => `| \`${r.id}\` | ${r.audit} | ${r.type} | ${r.title.replace(/\|/g, '\\|')} | ${r.defaultSeverity} | ${(r.evidenceNeeded || []).map((e) => `\`${e}\``).join(', ')} |`)
    .join('\n');
  return `# Rule IDs (permanent)

<!-- Generated from references/rules.json by scripts/generate-rule-ids.mjs. Do not edit by hand. -->

Rule IDs are permanent identifiers: never renumber or reuse one. New rules are appended to \`references/rules.json\` and this file is regenerated. Audit modules and \`scripts/analyze.mjs\` reuse these IDs. Fingerprints are \`<ruleId>::<normalized URL pattern or file path>\` — no line numbers, no finding IDs.

## Ownership (from references/master-rules.md)

- Alt text: audit 04
- Broken links and orphan pages: audit 12
- Render-blocking: audit 15
- Layout shift: audit 14

## Manual / judgment rules

Manual or judgment rules use \`R<NN>-MANUAL-<SHORT-NAME>\` (the \`NN\` matches the audit). They have \`evidenceNeeded: ["manual"]\`: \`analyze.mjs\` reports them as **not tested** until a human/agent checks them.

## Rules

| Rule ID | Audit | Type | Title | Default severity | Evidence needed |
|---------|-------|------|-------|------------------|-----------------|
${rows}

## Notes

- \`scripts/analyze.mjs\` reads \`rules.json\` and writes candidate findings; a rule is always one of \`pass\`, \`fail\`, \`not applicable\` or \`not tested\`. Missing evidence is \`not tested\`, never \`pass\`.
- Source URLs and date checked for every rule are in \`references/rules.json\`.
- There is no fixed title or description character-limit rule: Google publishes no such limit.
`;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP);
    return 0;
  }
  const doc = JSON.parse(readFileSync(RULES_PATH, 'utf8'));
  const markdown = generateRuleIdsMarkdown(doc);
  if (argv.includes('--check')) {
    let current = '';
    try {
      current = readFileSync(OUT_PATH, 'utf8');
    } catch {
      current = '';
    }
    if (current !== markdown) {
      process.stderr.write('rule-ids.md is out of date; run: node scripts/generate-rule-ids.mjs\n');
      return 1;
    }
    process.stdout.write(`rule-ids.md matches rules.json (${doc.rules.length} rules)\n`);
    return 0;
  }
  writeFileSync(OUT_PATH, markdown, 'utf8');
  process.stdout.write(`rule-ids.md generated from rules.json (${doc.rules.length} rules)\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
