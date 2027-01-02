#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { EXIT } from './lib/constants.mjs';
import { normalizeFileForFingerprint, normalizeUrlForFingerprint } from './lib/findings.mjs';

const HELP = `diff-reports.mjs — compare two findings JSON files by fingerprint

Usage:
  node scripts/diff-reports.mjs <old.json> <new.json> [--json]

Input format (audit findings JSON, e.g. audit-reports/07-technical-seo.json):
  {
    "audit": "07",
    "checkedUrls": ["https://example.com/", "..."],
    "checkedFiles": ["src/app.php"],
    "findings": [
      {
        "id": "A07-001",
        "ruleId": "R07-SOFT404",
        "urlPattern": "/product/{slug}",      // or "url": "..." or "file": "path/file"
        "fingerprint": "R07-SOFT404::/product/{slug}",
        "severity": "P1",
        "status": "Open",
        "title": "..."
      }
    ]
  }

Rules:
  - Fingerprint = rule ID + normalized URL pattern or file path (line numbers and finding IDs are ignored)
  - Groups: new, no longer found, unchanged, regressed
  - "No longer found" is only "verified fixed" when the finding's URL/file was actually checked in the new run;
    otherwise it is reported as "not checked in new run"
  - Regressed = same fingerprint with new status Reopened, a previously Verified/Fixed/Deferred finding now
    Open/Blocked/Fix approved, or a worse severity than before

Exit codes: 0 = no regressions, 1 = regressions found, 2 = could not run
`;

function normStatus(s) {
  return String(s || '')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sevRank(s) {
  const m = /^P([0-3])$/i.exec(String(s || '').trim());
  return m ? Number(m[1]) : null;
}

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function patternMatchesUrl(pattern, url) {
  let normalized;
  try {
    normalized = normalizeUrlForFingerprint(url);
  } catch {
    return false;
  }
  const placeholder = String(pattern).replace(/\{[^}]+\}|:[a-z]+/gi, '__SEG__');
  const withSlash = placeholder.startsWith('/') || placeholder.includes('://') ? placeholder : '/' + placeholder;
  const hostless = withSlash.replace(/^https?:\/\/[^/]+/i, '');
  const regex = new RegExp(escapeRe(hostless).replace(/__SEG__/g, '[^/]+') + '/?$', 'i');
  // compare against path portion of normalized (host + path) — match path at end
  return regex.test(normalized) || regex.test('/' + normalized.split('/').slice(1).join('/'));
}

function locationOf(finding) {
  if (finding.urlPattern) return { type: 'urlPattern', value: String(finding.urlPattern) };
  if (finding.url) return { type: 'url', value: String(finding.url) };
  if (finding.file) return { type: 'file', value: normalizeFileForFingerprint(finding.file) };
  return null;
}

function computeFingerprint(finding) {
  const ruleId = finding.ruleId;
  if (!ruleId) throw new Error(`Finding ${finding.id || '?'} has no ruleId`);
  const loc = locationOf(finding);
  let locValue = '';
  if (loc?.type === 'urlPattern') locValue = loc.value;
  else if (loc?.type === 'url') locValue = normalizeUrlForFingerprint(loc.value);
  else if (loc?.type === 'file') locValue = loc.value;
  return `${ruleId}::${locValue}`;
}

function wasChecked(finding, newReport) {
  const loc = locationOf(finding);
  const checkedUrls = Array.isArray(newReport.checkedUrls) ? newReport.checkedUrls : [];
  const checkedFiles = Array.isArray(newReport.checkedFiles) ? newReport.checkedFiles : [];
  const checkedPatterns = Array.isArray(newReport.checkedPatterns) ? newReport.checkedPatterns : [];
  if (!loc) return false;
  if (loc.type === 'url') {
    const target = normalizeUrlForFingerprint(loc.value);
    return checkedUrls.some((u) => normalizeUrlForFingerprint(u) === target);
  }
  if (loc.type === 'urlPattern') {
    if (checkedPatterns.includes(loc.value)) return true;
    return checkedUrls.some((u) => patternMatchesUrl(loc.value, u));
  }
  if (loc.type === 'file') {
    const target = normalizeFileForFingerprint(loc.value);
    return checkedFiles.some((f) => normalizeFileForFingerprint(f) === target);
  }
  return false;
}

const CLOSED = new Set(['verified', 'fixed - unverified', 'deferred', "deferred / won't fix"]);
const OPENISH = new Set(['open', 'reopened', 'blocked', 'fix approved']);

function isRegression(oldFinding, newFinding) {
  const oldStatus = normStatus(oldFinding.status);
  const newStatus = normStatus(newFinding.status);
  if (newStatus === 'reopened') return true;
  if (CLOSED.has(oldStatus) && OPENISH.has(newStatus)) return true;
  const oldSev = sevRank(oldFinding.severity);
  const newSev = sevRank(newFinding.severity);
  if (oldSev !== null && newSev !== null && newSev < oldSev) return true;
  return false;
}

export function diffReports(oldReport, newReport) {
  const oldFindings = Array.isArray(oldReport.findings) ? oldReport.findings : [];
  const newFindings = Array.isArray(newReport.findings) ? newReport.findings : [];
  const oldMap = new Map();
  for (const f of oldFindings) oldMap.set(computeFingerprint(f), f);
  const newMap = new Map();
  for (const f of newFindings) newMap.set(computeFingerprint(f), f);

  const groups = { new: [], noLongerFound: [], verifiedFixed: [], notChecked: [], unchanged: [], regressed: [] };
  const describe = (f, fp) => ({
    fingerprint: fp,
    ruleId: f.ruleId,
    id: f.id || null,
    title: f.title || null,
    severity: f.severity || null,
    status: f.status || null,
  });

  for (const [fp, f] of oldMap) {
    if (!newMap.has(fp)) {
      const entry = describe(f, fp);
      groups.noLongerFound.push(entry);
      if (wasChecked(f, newReport)) groups.verifiedFixed.push(entry);
      else groups.notChecked.push(entry);
    }
  }
  for (const [fp, f] of newMap) {
    if (!oldMap.has(fp)) {
      groups.new.push(describe(f, fp));
    } else if (isRegression(oldMap.get(fp), f)) {
      groups.regressed.push(describe(f, fp));
    } else {
      groups.unchanged.push(describe(f, fp));
    }
  }
  const byFp = (a, b) => a.fingerprint.localeCompare(b.fingerprint);
  for (const key of Object.keys(groups)) groups[key].sort(byFp);
  return groups;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP);
    return 0;
  }
  const flags = argv.filter((a) => a.startsWith('--'));
  const positional = argv.filter((a) => !a.startsWith('--'));
  if (flags.some((f) => f !== '--json') || positional.length !== 2) {
    process.stderr.write('diff-reports: expected <old.json> <new.json> [--json]\nRun with --help for usage.\n');
    return EXIT.ERROR;
  }
  const [oldFile, newFile] = positional;
  for (const f of [oldFile, newFile]) {
    if (!existsSync(f)) {
      process.stderr.write(`diff-reports: file not found: ${f}\n`);
      return EXIT.ERROR;
    }
  }
  let oldReport;
  let newReport;
  try {
    oldReport = JSON.parse(readFileSync(oldFile, 'utf8'));
    newReport = JSON.parse(readFileSync(newFile, 'utf8'));
  } catch (err) {
    process.stderr.write(`diff-reports: invalid JSON: ${err.message}\n`);
    return EXIT.ERROR;
  }
  let groups;
  try {
    groups = diffReports(oldReport, newReport);
  } catch (err) {
    process.stderr.write(`diff-reports: ${err.message}\n`);
    return EXIT.ERROR;
  }
  if (flags.includes('--json')) {
    process.stdout.write(JSON.stringify(groups, null, 2) + '\n');
  } else {
    process.stdout.write(
      `diff-reports: ${oldFile} -> ${newFile}\n` +
        `  new: ${groups.new.length}\n` +
        `  no longer found: ${groups.noLongerFound.length} (verified fixed: ${groups.verifiedFixed.length}, not checked in new run: ${groups.notChecked.length})\n` +
        `  unchanged: ${groups.unchanged.length}\n` +
        `  regressed: ${groups.regressed.length}\n`
    );
    for (const g of ['new', 'noLongerFound', 'regressed']) {
      for (const item of groups[g]) {
        process.stdout.write(`  [${g}] ${item.fingerprint} (${item.status || '?'}, ${item.severity || '?'})\n`);
      }
    }
  }
  return groups.regressed.length > 0 ? EXIT.PROBLEMS : EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
