#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXIT } from './lib/constants.mjs';
import { UsageError, parseArgs, wantsHelp } from './lib/args.mjs';
import {
  normalizeFileForFingerprint,
  normalizeUrlForFingerprint,
} from './lib/findings.mjs';
import { hasPublicRootSegment } from './lib/safety.mjs';
import { stableStringify, utcNow } from './lib/json.mjs';
import { parseReport, validateReport } from './validate-report.mjs';

const HELP = `report-to-json.mjs — convert a valid Markdown audit report into findings JSON

Usage:
  node scripts/report-to-json.mjs <report.md> [--out <file.json>] [--allow-public-out]

Options:
  --out <file>             Output JSON path (default: same folder, same name with .json)
  --allow-public-out       Allow output inside public_html/www/htdocs/public (owner agreement only)
  --help                   Show this help

Output:
  { schema: "audit-findings/1", audit, generatedAt, checkedUrls, checkedFiles, checkedPatterns, findings: [ ... ] }
  Each finding matches references/finding.schema.json (id, audit, ruleId, fingerprint, severity, confidence,
  status, affected, url, urlPattern, file, line, problem, evidence, evidenceFile, impact, fix, verification).
  - Rule ID is required; manual/judgment rules use R<NN>-MANUAL-<SHORT-NAME>
  - fingerprint = ruleId::normalized URL pattern or URL or file path (no line numbers, no finding IDs)
  - checkedUrls / checkedFiles / checkedPatterns come from Scope & coverage plus finding locations

Exit codes: 0 = JSON written, 1 = report invalid (no JSON written), 2 = could not run
`;

const SCHEMA_STATUS = new Map([
  ['open', 'Open'],
  ['fix approved', 'Fix approved'],
  ['fixed - unverified', 'Fixed – unverified'],
  ['verified', 'Verified'],
  ['reopened', 'Reopened'],
  ['blocked', 'Blocked'],
  ["deferred / won't fix", "Deferred / Won't fix"],
  ['deferred', "Deferred / Won't fix"],
]);

const SCHEMA_CONFIDENCE = new Map([
  ['confirmed', 'Confirmed'],
  ['assumption', 'Assumption'],
  ['needs verification', 'Needs verification'],
]);

function normText(value) {
  return String(value || '')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function toSeverity(value) {
  const m = /^P([0-3])\b/.exec(String(value || '').trim());
  return m ? `P${m[1]}` : null;
}

function extractUrl(text) {
  const m = /https?:\/\/[^\s)\]"'<>,;]+/i.exec(String(text || ''));
  if (!m) return null;
  return m[0].replace(/[.,;:]+$/, '');
}

function extractUrlPattern(text) {
  const re = /`?(\/[A-Za-z0-9_.\-/]*(?::[A-Za-z0-9_]+|\{[A-Za-z0-9_]+\})[A-Za-z0-9_.\-/]*)`?/g;
  const m = re.exec(String(text || ''));
  if (!m) return null;
  return m[1].replace(/[.,;:]+$/, '');
}

function extractFile(text) {
  const value = String(text || '').trim();
  if (!value || /^none\b/i.test(value)) return { file: null, line: null };
  const first = value.split(',')[0].trim().replace(/^`|`$/g, '');
  if (!first || /^none\b/i.test(first)) return { file: null, line: null };
  const lm = /^(.*?):(\d+)(?::\d+)?$/.exec(first);
  if (lm) return { file: lm[1].replace(/^`|`$/g, '').trim(), line: Number(lm[2]) };
  return { file: first, line: null };
}

function extractEvidenceFile(text) {
  const re = /`([^`\n]+\.json)`/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const token = m[1].trim();
    if (/evidence[\\/]|\.json$/i.test(token) && !/\s/.test(token)) return token;
  }
  return null;
}

function extractScope(scopeText, findings) {
  const checkedUrls = new Set();
  const checkedFiles = new Set();
  const checkedPatterns = new Set();
  const text = String(scopeText || '');

  for (const m of text.matchAll(/https?:\/\/[^\s)\]"'<>,;`]+/gi)) {
    checkedUrls.add(m[0].replace(/[.,;:]+$/, ''));
  }
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const token = m[1].trim();
    if (!token || /[<>{}\s*?]/.test(token) || /^https?:\/\//i.test(token)) continue;
    if (token.startsWith('/') && /(?::[A-Za-z0-9_]+|\{[A-Za-z0-9_]+\})/.test(token)) {
      checkedPatterns.add(token);
      continue;
    }
    if (/^[A-Za-z0-9_.\-/\\]+\.[A-Za-z0-9]+$/.test(token) || token === '.htaccess' || /^[\w.-]+\/[\w./-]+$/.test(token)) {
      checkedFiles.add(normalizeFileForFingerprint(token));
    }
  }
  for (const f of findings) {
    if (f.url) checkedUrls.add(f.url);
    if (f.file) checkedFiles.add(normalizeFileForFingerprint(f.file));
    if (f.urlPattern) checkedPatterns.add(f.urlPattern);
  }
  return {
    checkedUrls: [...checkedUrls].sort(),
    checkedFiles: [...checkedFiles].sort(),
    checkedPatterns: [...checkedPatterns].sort(),
  };
}

export function reportToJson(markdown, { filename = 'report.md' } = {}) {
  const validation = validateReport(markdown);
  if (validation.errors.length > 0) {
    return { errors: validation.errors, warnings: validation.warnings, json: null };
  }
  const parsed = parseReport(markdown);
  const findings = [];
  for (const f of parsed.findings) {
    const fields = f.fields;
    const ruleId = (fields['rule id'] || '').trim();
    const severity = toSeverity(fields.severity);
    const confidence = SCHEMA_CONFIDENCE.get(normText(fields.confidence)) || fields.confidence;
    const status = SCHEMA_STATUS.get(normText(fields.status)) || fields.status;
    const affected = fields['affected page / url'] || '';
    const url = extractUrl(affected);
    const urlPattern = extractUrlPattern(affected);
    const { file, line } = extractFile(fields['file path / line']);
    let fingerprintLocation;
    if (urlPattern) fingerprintLocation = urlPattern;
    else if (url) fingerprintLocation = normalizeUrlForFingerprint(url);
    else if (file) fingerprintLocation = normalizeFileForFingerprint(file);
    else fingerprintLocation = '';
    findings.push({
      id: f.id,
      audit: f.audit,
      ruleId,
      fingerprint: `${ruleId}::${fingerprintLocation}`,
      title: f.title,
      severity,
      confidence,
      status,
      affected,
      url,
      urlPattern,
      file,
      line,
      problem: fields.problem || '',
      evidence: fields.evidence || '',
      evidenceFile: extractEvidenceFile(fields.evidence),
      impact: fields.impact || '',
      fix: fields['recommended fix'] || '',
      verification: fields['verification method'] || '',
    });
  }
  const auditFromFile = /^(\d{2})-/.exec(basename(filename));
  const auditFromHeading = /^#\s+Audit\s+(\d{2})\b/m.exec(markdown);
  const audit = findings[0]?.audit || auditFromFile?.[1] || auditFromHeading?.[1] || '00';
  const scope = extractScope(parsed.scopeText, findings);
  return {
    errors: [],
    warnings: validation.warnings,
    json: {
      schema: 'audit-findings/1',
      audit,
      generatedAt: utcNow(),
      checkedUrls: scope.checkedUrls,
      checkedFiles: scope.checkedFiles,
      checkedPatterns: scope.checkedPatterns,
      findings,
    },
  };
}

async function main() {
  const argv = process.argv.slice(2);
  if (wantsHelp(argv)) {
    process.stdout.write(HELP);
    return EXIT.OK;
  }
  let parsed;
  try {
    parsed = parseArgs(argv, { value: ['--out'], flags: ['--allow-public-out'] });
  } catch (err) {
    process.stderr.write(`report-to-json: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  if (parsed.positional.length !== 1) {
    process.stderr.write('report-to-json: expected exactly one report file\nRun with --help for usage.\n');
    return EXIT.ERROR;
  }
  const reportFile = parsed.positional[0];
  if (!existsSync(reportFile)) {
    process.stderr.write(`report-to-json: file not found: ${reportFile}\n`);
    return EXIT.ERROR;
  }
  const outFile =
    parsed.options['--out'] ||
    join(dirname(reportFile), basename(reportFile).replace(/\.md$/i, '') + '.json');
  if (!parsed.options['--allow-public-out'] && hasPublicRootSegment(dirname(outFile))) {
    process.stderr.write(
      `report-to-json: Refusing to write inside a public web root (public_html, www, htdocs, public): ${dirname(outFile)}. ` +
        'Pick a folder outside the web root, or pass --allow-public-out only with explicit owner agreement.\n'
    );
    return EXIT.ERROR;
  }
  let text;
  try {
    text = readFileSync(reportFile, 'utf8');
  } catch (err) {
    process.stderr.write(`report-to-json: could not read ${reportFile}: ${err.message}\n`);
    return EXIT.ERROR;
  }
  let result;
  try {
    result = reportToJson(text, { filename: reportFile });
  } catch (err) {
    process.stderr.write(`report-to-json: could not parse report: ${err.message}\n`);
    return EXIT.ERROR;
  }
  if (result.errors.length > 0) {
    process.stdout.write(`FAIL ${reportFile} — ${result.errors.length} error(s)\n`);
    for (const e of result.errors) process.stdout.write(`ERROR: ${e}\n`);
    return EXIT.PROBLEMS;
  }
  try {
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, stableStringify(result.json) + '\n', 'utf8');
  } catch (err) {
    process.stderr.write(`report-to-json: could not write ${outFile}: ${err.message}\n`);
    return EXIT.ERROR;
  }
  for (const w of result.warnings) process.stdout.write(`WARN: ${w}\n`);
  process.stdout.write(
    `report-to-json: ${result.json.findings.length} finding(s), ${result.json.checkedUrls.length} checked URL(s), ${result.json.checkedFiles.length} checked file(s) -> ${outFile}\n`
  );
  return EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
