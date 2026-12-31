#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const HELP = `validate-report.mjs — validate an audit report (Markdown)

Usage:
  node scripts/validate-report.mjs <file>

Checks:
  - required header fields (Status, Audited, Target, Auditor) and sections
  - required finding fields; valid severity and status values
  - duplicate finding IDs (fail); non-sequential IDs (warning only — IDs are never reused)
  - summary table counts match findings
  - leftover <placeholders> outside code
  - P0/P1 marked Assumption (not allowed; cap at P2)
  - findings marked Verified without a matching Fix log row; status mismatches with Fix log
  - likely secrets (reported by type and line only — the value is never printed)
Headings inside fenced code blocks are ignored.

Exit codes: 0 = valid (warnings allowed), 1 = problems found, 2 = could not run
`;

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'];
const CONFIDENCES = ['confirmed', 'assumption', 'needs verification'];
const STATUSES = [
  'open',
  'fix approved',
  'fixed - unverified',
  "won't fix",
  "deferred / won't fix",
  'deferred',
  'verified',
  'reopened',
  'blocked',
];

const REQUIRED_HEADER = ['Status', 'Audited', 'Target', 'Auditor'];
const REQUIRED_SECTIONS = [
  'Executive summary',
  'Scope & coverage',
  'Complete findings',
  'Tests performed',
  'Tests not performed',
  'Prioritized repair roadmap',
];
const REQUIRED_FIELDS = [
  'Audit category',
  'Rule ID',
  'Affected page / URL',
  'File path / line',
  'Severity',
  'Confidence',
  'Status',
  'Problem',
  'Evidence',
  'Impact',
  'Recommended fix',
  'Verification method',
];

const SECRET_PATTERNS = [
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'API secret key', re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Stripe key', re: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/ },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { name: 'JSON Web Token', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { name: 'Bearer token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}/ },
  {
    name: 'password/secret assignment',
    re: /\b(?:password|passwd|pwd|api[_-]?key|secret|access[_-]?token)\s*[:=]\s*["']?([A-Za-z0-9_\-+/=]{10,})/i,
    valueGroup: 1,
  },
];

function normStatus(value) {
  return String(value || '')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normConfidence(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeSeverity(value) {
  const m = /^P([0-3])\b/.exec(String(value || '').trim());
  return m ? `P${m[1]}` : null;
}

function stripInlineCode(line) {
  return line.replace(/`[^`]*`/g, ' ');
}

export function parseReport(text) {
  const lines = text.split(/\r?\n/);
  let inFence = false;
  const headings = [];
  const fenceMask = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      fenceMask.push(true);
      continue;
    }
    fenceMask.push(inFence);
    if (!inFence) {
      const h = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
      if (h) headings.push({ level: h[1].length, text: h[2].trim(), line: i + 1, index: i });
    }
  }

  const sectionIndex = new Map();
  for (const h of headings) {
    if (h.level === 2) sectionIndex.set(h.text.toLowerCase(), h);
  }

  const header = {};
  const firstSection = headings.find((h) => h.level === 2);
  const headerEnd = firstSection ? firstSection.index : lines.length;
  for (let i = 0; i < headerEnd; i++) {
    const re = /\*\*(Status|Audited|Target|Auditor):\*\*/g;
    let m;
    while ((m = re.exec(lines[i])) !== null) header[m[1]] = lines[i];
  }

  const findings = [];
  const findingHeadingIndexes = [];
  for (const h of headings) {
    if (h.level !== 3) continue;
    const m = /^(A(\d{2})-(\d{3}))\s+[—–-]\s+(.+)$/.exec(h.text);
    if (!m) continue;
    findingHeadingIndexes.push(h.index);
    const finding = { id: m[1], audit: m[2], number: Number(m[3]), title: m[4].trim(), line: h.line, fields: {} };
    let j = h.index + 1;
    while (j < lines.length) {
      if (fenceMask[j]) {
        j++;
        continue;
      }
      if (/^#{2,3}\s/.test(lines[j])) break;
      const fm = /^\s*-\s+\*\*(.+?):\*\*\s*(.*)$/.exec(lines[j]);
      if (fm) finding.fields[fm[1].trim().toLowerCase()] = fm[2].trim();
      j++;
    }
    findings.push(finding);
  }

  const fixLog = new Map();
  const fixLogHeading = headings.find((h) => h.level === 2 && h.text.toLowerCase().startsWith('fix log'));
  if (fixLogHeading) {
    for (let i = fixLogHeading.index + 1; i < lines.length; i++) {
      if (!fenceMask[i] && /^##\s/.test(lines[i])) break;
      if (fenceMask[i]) continue;
      const row = /^\|\s*(A\d{2}-\d{3})\s*\|\s*([^|]+?)\s*\|/.exec(lines[i]);
      if (row) fixLog.set(row[1], normStatus(row[2]));
    }
  }

  const execHeading = sectionIndex.get('executive summary');
  const scopeHeading = sectionIndex.get('scope & coverage');
  const nextH2 = (afterIndex) => {
    const next = headings.find((h) => h.level === 2 && h.index > afterIndex);
    return next ? next.index : lines.length;
  };
  const counts = {};
  const countsTable = { found: false, line: null };
  const verdictCounts = [];
  const indexIds = [];
  let indexFound = false;
  if (execHeading) {
    const end = nextH2(execHeading.index);
    for (let i = execHeading.index + 1; i < end; i++) {
      if (fenceMask[i]) continue;
      const cm = /^\|\s*(P[0-3])\s+[^|]*\|\s*(\d+)\s*\|/.exec(lines[i]);
      if (cm) {
        counts[cm[1]] = Number(cm[2]);
        countsTable.found = true;
        countsTable.line = i + 1;
      }
      if (!/^\s*\|/.test(lines[i])) {
        const re = /\b(\d+)\s+(critical|high|medium|low)\b/gi;
        let vm;
        while ((vm = re.exec(lines[i])) !== null) {
          verdictCounts.push({ count: Number(vm[1]), level: vm[2].toLowerCase() });
        }
      }
      if (/^\*\*Findings index\*\*/.test(lines[i].trim())) indexFound = true;
      if (indexFound) {
        const im = /^\|\s*(A\d{2}-\d{3})\s*\|/.exec(lines[i]);
        if (im) indexIds.push(im[1]);
      }
    }
  }

  let scopeHasSampling = false;
  let scopeText = '';
  if (scopeHeading) {
    const end = nextH2(scopeHeading.index);
    scopeText = lines.slice(scopeHeading.index + 1, end).join('\n');
    scopeHasSampling = /checked\s+\d+\s+of\s+\d+/i.test(scopeText);
  }

  return {
    lines,
    fenceMask,
    headings,
    sectionIndex,
    header,
    findings,
    fixLog,
    counts,
    countsTable,
    verdictCounts,
    indexFound,
    indexIds,
    scopeHasSampling,
    scopeText,
  };
}

export function validateReport(text) {
  const errors = [];
  const warnings = [];
  const parsed = parseReport(text);
  const { lines, fenceMask, sectionIndex, header, findings, fixLog } = parsed;

  for (const field of REQUIRED_HEADER) {
    if (!header[field]) errors.push(`Missing header field: **${field}:**`);
  }
  const statusHeader = header.Status ? /\*\*Status:\*\*\s*(.+)$/.exec(header.Status) : null;
  if (statusHeader) {
    const v = statusHeader[1].trim();
    if (!/^(In progress|Complete|Partial)\b/i.test(v)) {
      errors.push(`Header **Status:** must start with In progress, Complete, or Partial (got "${v.slice(0, 40)}")`);
    }
  }

  const sectionNamesLower = new Set([...sectionIndex.keys()]);
  for (const name of REQUIRED_SECTIONS) {
    if (!sectionNamesLower.has(name.toLowerCase())) errors.push(`Missing section: ## ${name}`);
  }
  if (sectionIndex.has('scope & coverage') && !parsed.scopeHasSampling) {
    errors.push('Scope & coverage must report "checked X of Y" URLs');
  }

  if (!parsed.indexFound) errors.push('Missing **Findings index** in Executive summary');
  if (!parsed.countsTable.found) errors.push('Missing severity counts table in Executive summary');

  const seenIds = new Map();
  const severityCounts = { P0: 0, P1: 0, P2: 0, P3: 0 };
  const numbers = [];
  let roadmapDepends = false;
  const roadmapHeading = parsed.headings.find((h) => h.level === 2 && h.text.toLowerCase().includes('repair roadmap'));
  if (roadmapHeading) {
    const end = lines.length;
    for (let i = roadmapHeading.index + 1; i < lines.length; i++) {
      if (!fenceMask[i] && /^##\s/.test(lines[i])) break;
      if (!fenceMask[i] && /\|\s*Depends on\s*\|/i.test(lines[i])) roadmapDepends = true;
    }
  }
  if (roadmapHeading && !roadmapDepends) errors.push('Repair roadmap table is missing the "Depends on" column');

  for (const finding of findings) {
    const id = finding.id;
    if (seenIds.has(id)) errors.push(`Duplicate finding ID ${id} (lines ${seenIds.get(id)} and ${finding.line})`);
    else seenIds.set(id, finding.line);
    numbers.push(finding.number);

    for (const field of REQUIRED_FIELDS) {
      if (!finding.fields[field.toLowerCase()]) {
        errors.push(`${id}: missing field **${field}:**`);
      }
    }

    const ruleId = (finding.fields['rule id'] || '').trim();
    if (ruleId) {
      const rm = /^R(\d{2})-(MANUAL-[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*|[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)$/.exec(ruleId);
      if (!rm) {
        errors.push(`${id}: invalid Rule ID "${ruleId}"`);
      } else if (rm[1] !== finding.audit) {
        errors.push(`${id}: Rule ID ${ruleId} does not match audit ${finding.audit}`);
      }
    }

    const sev = normalizeSeverity(finding.fields.severity);
    if (finding.fields.severity && !sev) errors.push(`${id}: invalid severity "${finding.fields.severity}"`);
    if (sev) severityCounts[sev]++;

    const conf = normConfidence(finding.fields.confidence);
    if (finding.fields.confidence && !CONFIDENCES.includes(conf)) {
      errors.push(`${id}: invalid confidence "${finding.fields.confidence}"`);
    }
    const status = normStatus(finding.fields.status);
    if (finding.fields.status && !STATUSES.includes(status)) {
      errors.push(`${id}: invalid status "${finding.fields.status}"`);
    }
    if (sev && (sev === 'P0' || sev === 'P1') && conf === 'assumption') {
      errors.push(`${id}: ${sev} cannot be marked Assumption (cap at P2 until confirmed)`);
    }

    if (status === 'verified' && fixLog.get(id) !== 'verified') {
      errors.push(`${id}: status Verified has no matching Verified row in Fix log`);
    }
    if (fixLog.has(id) && status && fixLog.get(id) !== status) {
      errors.push(`${id}: finding status "${finding.fields.status}" does not match Fix log status "${fixLog.get(id)}"`);
    }
  }

  for (const id of fixLog.keys()) {
    if (!seenIds.has(id)) errors.push(`Fix log references unknown finding ID ${id}`);
  }
  for (const id of parsed.indexIds) {
    if (!seenIds.has(id)) errors.push(`Findings index references unknown finding ID ${id}`);
  }

  if (numbers.length > 0) {
    const sorted = [...numbers].sort((a, b) => a - b);
    const unique = [...new Set(sorted)];
    for (let i = 1; i < unique.length; i++) {
      if (unique[i] === unique[i - 1]) continue;
      if (unique[i] !== unique[i - 1] + 1) warnings.push(`Non-sequential finding IDs (gap between ${unique[i - 1]} and ${unique[i]})`);
    }
    if (unique[0] !== 1) warnings.push(`Finding numbering starts at ${unique[0]} instead of 001`);
  }

  if (parsed.countsTable.found) {
    for (const sev of SEVERITIES) {
      const reported = parsed.counts[sev];
      if (reported === undefined) {
        errors.push(`Severity counts table is missing row for ${sev}`);
        continue;
      }
      if (reported !== severityCounts[sev]) {
        errors.push(`${sev} summary count ${reported} does not match ${severityCounts[sev]} finding(s)`);
      }
    }
  }

  const LEVEL_TO_SEV = { critical: 'P0', high: 'P1', medium: 'P2', low: 'P3' };
  const checkedVerdict = new Set();
  for (const vc of parsed.verdictCounts) {
    const sev = LEVEL_TO_SEV[vc.level];
    if (!sev) continue;
    const key = `${vc.level}:${vc.count}`;
    if (checkedVerdict.has(key)) continue;
    checkedVerdict.add(key);
    if (vc.count !== severityCounts[sev]) {
      errors.push(`Verdict says ${vc.count} ${vc.level} but findings have ${severityCounts[sev]} ${sev}`);
    }
  }

  // leftover placeholders outside fenced code and inline code
  for (let i = 0; i < lines.length; i++) {
    if (fenceMask[i]) continue;
    const cleaned = stripInlineCode(lines[i]).replace(/<!--[\s\S]*?-->/g, ' ');
    const re = /<([^<>\n]{1,80})>/g;
    let m;
    while ((m = re.exec(cleaned)) !== null) {
      const inner = m[1]
        .trim()
        .split(/\s+/)[0]
        .toLowerCase();
      if (inner.startsWith('http://') || inner.startsWith('https://') || inner.startsWith('mailto:')) continue;
      errors.push(`Placeholder left at line ${i + 1}: <${m[1].slice(0, 40)}>`);
      break;
    }
  }

  // likely secrets — never echo the value
  for (let i = 0; i < lines.length; i++) {
    for (const p of SECRET_PATTERNS) {
      const m = p.re.exec(lines[i]);
      if (!m) continue;
      if (p.valueGroup) {
        const val = m[p.valueGroup] || '';
        if (/REDACTED|\*\*\*|example|placeholder|your[_-]/i.test(val)) continue;
      }
      errors.push(`Likely secret at line ${i + 1} (${p.name}) — remove it and rotate the credential`);
    }
  }

  return { errors, warnings, findings: findings.length, severityCounts };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv.length !== 1 || argv[0].startsWith('--')) {
    process.stderr.write('validate-report: expected exactly one file\nRun with --help for usage.\n');
    return 2;
  }
  const file = argv[0];
  if (!existsSync(file)) {
    process.stderr.write(`validate-report: file not found: ${file}\n`);
    return 2;
  }
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    process.stderr.write(`validate-report: could not read ${file}: ${err.message}\n`);
    return 2;
  }
  let result;
  try {
    result = validateReport(text);
  } catch (err) {
    process.stderr.write(`validate-report: could not parse ${file}: ${err.message}\n`);
    return 2;
  }
  const ok = result.errors.length === 0;
  process.stdout.write(`${ok ? 'OK' : 'FAIL'} ${file} — ${result.findings} finding(s), ${result.errors.length} error(s), ${result.warnings.length} warning(s)\n`);
  for (const w of result.warnings) process.stdout.write(`WARN: ${w}\n`);
  for (const e of result.errors) process.stdout.write(`ERROR: ${e}\n`);
  return ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
