#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXIT } from './lib/constants.mjs';
import { UsageError, parseArgs, wantsHelp } from './lib/args.mjs';
import { hasPublicRootSegment } from './lib/safety.mjs';
import { parseReport } from './validate-report.mjs';

const HELP = `to-html.mjs — build one self-contained client HTML report from a report folder

Usage:
  node scripts/to-html.mjs <report-folder> --out <file.html> [--allow-public-out]

Options:
  --out <file>          Output HTML file (default: <report-folder>/report.html)
  --allow-public-out    Allow output inside public_html/www/htdocs/public (owner agreement only)
  --help                Show this help

Behaviour:
  - Reads every NN-*.md audit report in the folder (sorted by name) plus MASTER-AUDIT-SUMMARY.md if present
  - One self-contained HTML file: inline CSS only, no external requests, no JavaScript required
  - Shows severity summary, coverage, findings, fixes and tests not performed
  - Works on mobile and in print (@media print)
  - All report content is HTML-escaped; only http and https URLs become clickable links
  - Supports Bangla and Arabic text direction (dir="auto" + unicode-bidi: plaintext, UTF-8)

Exit codes: 0 = HTML written, 1 = no reports found, 2 = could not run
`;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linkifyEscaped(escaped) {
  // Input is already HTML-escaped. Only http/https URLs inside escaped text become anchors.
  return escaped.replace(/https?:\/\/[^\s&<>"')]+/g, (raw) => {
    const url = raw.replace(/[.,;:]+$/, '');
    if (!/^https?:\/\//i.test(url)) return raw;
    const trailing = raw.slice(url.length);
    const href = escapeHtml(url);
    return `<a href="${href}" rel="noopener noreferrer">${escapeHtml(url)}</a>${trailing}`;
  });
}

function renderInline(text) {
  return String(text ?? '')
    .split(/(`[^`]+`)/g)
    .map((part) => {
      if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      return linkifyEscaped(escapeHtml(part));
    })
    .join('');
}

function splitTableRow(line) {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  return row.split('|').map((c) => c.trim());
}

function isTableSeparator(line) {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function renderTable(block) {
  const rows = block.map((l) => splitTableRow(l));
  const header = rows[0];
  const body = rows.slice(2);
  const headHtml = header.map((c) => `<th>${renderInline(c)}</th>`).join('');
  const bodyHtml = body
    .map((cells) => `<tr>${cells.map((c) => `<td>${renderInline(c)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`;
}

function renderBlocks(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }
    if (line.startsWith('|')) {
      const block = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        block.push(lines[i]);
        i++;
      }
      if (block.length >= 2 && isTableSeparator(block[1])) {
        out.push(renderTable(block));
      } else {
        for (const l of block) out.push(`<div class="line">${renderInline(l.trim())}</div>`);
      }
      continue;
    }
    out.push(`<div class="line">${renderInline(line.replace(/^[-*]\s+/, ''))}</div>`);
    i++;
  }
  return out.join('\n');
}

function sectionText(markdown, headings, name) {
  const lines = markdown.split(/\r?\n/);
  const heading = headings.find((h) => h.level === 2 && h.text.toLowerCase() === name.toLowerCase());
  if (!heading) return '';
  const next = headings.find((h) => h.level === 2 && h.index > heading.index);
  const end = next ? next.index : lines.length;
  return lines
    .slice(heading.index + 1, end)
    .join('\n')
    .trim();
}

function severityRowClass(sev) {
  return `sev sev-${String(sev || '').toLowerCase()}`;
}

export function buildHtml(folder) {
  const files = readdirSync(folder).sort();
  const reportFiles = files.filter((f) => /^\d{2}-.*\.md$/i.test(f));
  const hasMaster = files.includes('MASTER-AUDIT-SUMMARY.md');
  const allFiles = [...reportFiles, ...(hasMaster ? ['MASTER-AUDIT-SUMMARY.md'] : [])];
  const reports = [];
  for (const file of allFiles) {
    const markdown = readFileSync(join(folder, file), 'utf8');
    const parsed = parseReport(markdown);
    let statusText = '';
    const statusLine = parsed.header && parsed.header.Status ? parsed.header.Status : '';
    const sm = /\*\*Status:\*\*\s*([^·*]+)/.exec(statusLine);
    if (sm) statusText = sm[1].trim();
    const counts = { P0: 0, P1: 0, P2: 0, P3: 0 };
    const findings = parsed.findings.map((f) => {
      const fields = f.fields;
      const sev = /^P([0-3])/.exec(fields.severity || '');
      const sevCode = sev ? `P${sev[1]}` : '';
      if (sevCode) counts[sevCode]++;
      return { id: f.id, title: f.title, severity: sevCode || fields.severity || '', fields };
    });
    reports.push({
      file,
      title: (parsed.headings.find((h) => h.level === 1)?.text || file).trim(),
      status: statusText,
      findings,
      counts,
      executive: sectionText(markdown, parsed.headings, 'Executive summary'),
      scope: sectionText(markdown, parsed.headings, 'Scope & coverage'),
      testsPerformed: sectionText(markdown, parsed.headings, 'Tests performed'),
      testsNotPerformed: sectionText(markdown, parsed.headings, 'Tests not performed'),
      roadmap: sectionText(markdown, parsed.headings, 'Prioritized repair roadmap'),
      fixLog: sectionText(markdown, parsed.headings, 'Fix log'),
    });
  }
  if (reports.length === 0) return { html: null, reports: 0 };

  const totals = { P0: 0, P1: 0, P2: 0, P3: 0 };
  for (const r of reports) for (const k of Object.keys(totals)) totals[k] += r.counts[k] || 0;

  const auditSections = reports
    .map((r) => {
      const findingsHtml = r.findings.length
        ? r.findings
            .map((f) => {
              const fields = f.fields;
              const rows = [
                ['Rule ID', fields['rule id']],
                ['Affected page / URL', fields['affected page / url']],
                ['File path / line', fields['file path / line']],
                ['Confidence', fields.confidence],
                ['Status', fields.status],
                ['Problem', fields.problem],
                ['Evidence', fields.evidence],
                ['Impact', fields.impact],
                ['Recommended fix', fields['recommended fix']],
                ['Verification method', fields['verification method']],
              ]
                .filter(([, v]) => v)
                .map(
                  ([label, value]) =>
                    `<div class="field"><span class="field-label">${escapeHtml(label)}</span><div class="field-value" dir="auto">${renderInline(value)}</div></div>`
                )
                .join('\n');
              return `<article class="finding" id="${escapeHtml(f.id)}">
  <header class="finding-head"><span class="${severityRowClass(f.severity)}">${escapeHtml(f.severity)}</span> <h3 dir="auto">${escapeHtml(f.id)} — ${escapeHtml(f.title)}</h3></header>
  ${rows}
</article>`;
            })
            .join('\n')
        : '<p class="muted">No findings reported.</p>';
      const fixBlocks = r.findings
        .filter((f) => f.fields['recommended fix'] || f.fields['verification method'])
        .map(
          (f) =>
            `<div class="fix"><strong>${escapeHtml(f.id)}</strong> — <span dir="auto">${renderInline(f.fields['recommended fix'] || '')}</span>${
              f.fields['verification method']
                ? `<div class="muted">Verify: <span dir="auto">${renderInline(f.fields['verification method'])}</span></div>`
                : ''
            }</div>`
        )
        .join('\n');
      return `<section class="report" id="audit-${escapeHtml(r.file.replace(/[^a-z0-9]+/gi, '-'))}">
  <h2 dir="auto">${escapeHtml(r.title)}</h2>
  <p class="report-meta">${escapeHtml(r.file)}${r.status ? ` · Status: ${escapeHtml(r.status)}` : ''}</p>
  <div class="counts">
    ${Object.entries(r.counts)
      .map(([sev, n]) => `<span class="${severityRowClass(sev)}">${sev}: ${n}</span>`)
      .join(' ')}
  </div>
  ${r.executive ? `<div class="block"><h3>Summary</h3><div dir="auto">${renderBlocks(r.executive)}</div></div>` : ''}
  <div class="block"><h3>Coverage</h3><div dir="auto">${r.scope ? renderBlocks(r.scope) : '<p class="muted">Not stated.</p>'}</div></div>
  <div class="block"><h3>Findings</h3>${findingsHtml}</div>
  <div class="block"><h3>Fixes</h3>${fixBlocks || '<p class="muted">None.</p>'}${r.fixLog ? `<div class="fixlog" dir="auto">${renderBlocks(r.fixLog)}</div>` : ''}</div>
  <div class="block"><h3>Tests performed</h3><div dir="auto">${r.testsPerformed ? renderBlocks(r.testsPerformed) : '<p class="muted">None.</p>'}</div></div>
  <div class="block"><h3>Tests not performed</h3><div dir="auto">${r.testsNotPerformed ? renderBlocks(r.testsNotPerformed) : '<p class="muted">None listed.</p>'}</div></div>
  ${r.roadmap ? `<div class="block"><h3>Repair roadmap</h3><div dir="auto">${renderBlocks(r.roadmap)}</div></div>` : ''}
</section>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website audit report</title>
<style>
  :root { --ink:#1f2328; --muted:#59636e; --line:#d0d7de; --bg:#f6f8fa; --card:#ffffff; --accent:#0969da; }
  * { box-sizing: border-box; }
  html, body { margin:0; padding:0; }
  body { background:var(--bg); color:var(--ink); font:16px/1.55 -apple-system,"Segoe UI",Roboto,"Noto Sans Bengali","Noto Sans Arabic","Noto Naskh Arabic",Tahoma,Arial,sans-serif; }
  .wrap { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; }
  header.top { border-bottom:1px solid var(--line); padding-bottom:16px; margin-bottom:24px; }
  h1 { font-size: 28px; margin: 0 0 6px; }
  h2 { font-size: 21px; margin: 0 0 4px; }
  h3 { font-size: 16px; margin: 0 0 8px; }
  .muted { color: var(--muted); font-size: 14px; }
  .line, .field-value, .fix, .finding h3, .report h2 { unicode-bidi: plaintext; }
  .summary-table { width:100%; border-collapse:collapse; margin: 12px 0 24px; background: var(--card); }
  .summary-table th, .summary-table td { border:1px solid var(--line); padding:8px 10px; text-align:left; font-size:14px; }
  .summary-table th { background: var(--bg); }
  .report { background: var(--card); border:1px solid var(--line); border-radius:10px; padding:20px; margin-bottom:24px; }
  .report-meta { color:var(--muted); font-size:13px; margin:0 0 8px; word-break: break-word; }
  .counts { margin: 8px 0 16px; }
  .sev { display:inline-block; font-size:12px; font-weight:700; padding:2px 8px; border-radius: 999px; background:#eef1f4; margin-right:4px; white-space:nowrap; }
  .sev-p0 { background:#ffebe9; color:#b42318; }
  .sev-p1 { background:#fff0e5; color:#bc4c00; }
  .sev-p2 { background:#fff8c5; color:#725b00; }
  .sev-p3 { background:#ddf4ff; color:#0969da; }
  .block { margin-top: 18px; }
  .finding { border:1px solid var(--line); border-left:4px solid var(--accent); border-radius:8px; padding:14px; margin:12px 0 16px; }
  .finding-head { display:flex; flex-wrap:wrap; gap:6px; align-items:baseline; margin-bottom:8px; }
  .finding-head h3 { margin:0; }
  .field { display:grid; grid-template-columns: 170px 1fr; gap:8px; padding:4px 0; border-top:1px dashed var(--line); font-size:14px; }
  .field:first-of-type { border-top:0; }
  .field-label { color:var(--muted); font-weight:600; }
  .field-value { min-width:0; overflow-wrap:anywhere; }
  code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 13px; background: var(--bg); padding:1px 4px; border-radius:4px; }
  a { color: var(--accent); overflow-wrap:anywhere; }
  .fix { border-top:1px dashed var(--line); padding:8px 0; font-size:14px; }
  .fix:first-of-type { border-top:0; }
  .fixlog { margin-top:12px; font-size:14px; }
  .line { padding:2px 0; overflow-wrap:anywhere; }
  .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 10px 0; }
  .table-wrap table { border-collapse: collapse; width: max-content; min-width: 100%; font-size: 14px; }
  .table-wrap th, .table-wrap td { border:1px solid var(--line); padding:6px 8px; text-align:left; vertical-align:top; }
  .table-wrap th { background: var(--bg); }
  .table-wrap td { overflow-wrap:anywhere; }
  footer { color:var(--muted); font-size:13px; margin-top:32px; }
  @media (max-width: 640px) {
    .wrap { padding: 16px 12px 32px; }
    .report { padding: 14px; }
    .field { grid-template-columns: 1fr; gap:2px; }
    h1 { font-size: 23px; }
    h2 { font-size: 19px; }
  }
  @media print {
    body { background:#ffffff; font-size: 11pt; }
    .wrap { max-width: none; padding: 0; }
    .report { border: 0; padding: 0; margin-bottom: 18px; page-break-inside: avoid; }
    .finding { page-break-inside: avoid; border-color:#999; }
    .table-wrap { overflow: visible; }
    .table-wrap table { width: 100%; font-size: 9pt; }
    .table-wrap tr { page-break-inside: avoid; }
    a { color: #000; text-decoration: underline; }
    .sev { border:1px solid #999; background:#fff !important; color:#000 !important; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <h1>Website audit report</h1>
    <p class="muted">${reports.length} report file(s) · generated ${escapeHtml(new Date().toISOString())}</p>
  </header>
  <h2>Severity summary</h2>
  <table class="summary-table">
    <thead><tr><th>Severity</th><th>Count</th></tr></thead>
    <tbody>
      <tr><td><span class="${severityRowClass('P0')}">P0</span> Critical</td><td>${totals.P0}</td></tr>
      <tr><td><span class="${severityRowClass('P1')}">P1</span> High</td><td>${totals.P1}</td></tr>
      <tr><td><span class="${severityRowClass('P2')}">P2</span> Medium</td><td>${totals.P2}</td></tr>
      <tr><td><span class="${severityRowClass('P3')}">P3</span> Low</td><td>${totals.P3}</td></tr>
    </tbody>
  </table>
  ${auditSections}
  <footer>Self-contained report: no external requests, no JavaScript. Content is escaped; only http/https URLs are links. Screenshots and evidence files are not embedded.</footer>
</div>
</body>
</html>
`;
  return { html, reports: reports.length };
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
    process.stderr.write(`to-html: ${err.message}\nRun with --help for usage.\n`);
    return EXIT.ERROR;
  }
  if (parsed.positional.length !== 1) {
    process.stderr.write('to-html: expected exactly one report folder\nRun with --help for usage.\n');
    return EXIT.ERROR;
  }
  const folder = resolve(parsed.positional[0]);
  if (!existsSync(folder)) {
    process.stderr.write(`to-html: report folder not found: ${folder}\n`);
    return EXIT.ERROR;
  }
  const outFile = parsed.options['--out'] ? resolve(parsed.options['--out']) : join(folder, 'report.html');
  if (!parsed.options['--allow-public-out'] && hasPublicRootSegment(dirname(outFile))) {
    process.stderr.write(
      `to-html: Refusing to write inside a public web root (public_html, www, htdocs, public): ${dirname(outFile)}. ` +
        'Pick a folder outside the web root, or pass --allow-public-out only with explicit owner agreement.\n'
    );
    return EXIT.ERROR;
  }
  let built;
  try {
    built = buildHtml(folder);
  } catch (err) {
    process.stderr.write(`to-html: could not build report: ${err.message}\n`);
    return EXIT.ERROR;
  }
  if (built.reports === 0) {
    process.stderr.write(`to-html: no NN-*.md audit reports found in ${folder}\n`);
    return EXIT.PROBLEMS;
  }
  try {
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, built.html, 'utf8');
  } catch (err) {
    process.stderr.write(`to-html: could not write ${outFile}: ${err.message}\n`);
    return EXIT.ERROR;
  }
  process.stdout.write(`to-html: ${built.reports} report(s) -> ${outFile}\n`);
  return EXIT.OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
