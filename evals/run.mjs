#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFixtureServer } from './local-server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const AUDITS = ['03', '04', '07', '08', '12', '13'];

function parseArgs(argv) {
  const out = { tools: process.env.FWA_TOOLS_DIR || '', site: 'both' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tools') out.tools = argv[++i] || '';
    else if (argv[i] === '--site') out.site = argv[++i] || 'both';
    else if (argv[i] === '--help') {
      console.log('Usage: node evals/run.mjs [--tools <tools-folder>] [--site both|clean|broken]');
      process.exit(0);
    } else {
      console.error(`run.mjs: unknown argument ${argv[i]}`);
      process.exit(2);
    }
  }
  return out;
}

function runScript(script, args, timeoutMs = 600000) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [join(REPO, 'scripts', script), ...args], {
      cwd: REPO,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => finish(code));
    child.on('error', () => finish(null));
  });
}

function pathOf(raw) {
  try {
    return new URL(raw).pathname;
  } catch {
    return String(raw || '');
  }
}

function candidateMatches(candidate, expected) {
  if (candidate.ruleId !== expected.ruleId) return false;
  const target = expected.url;
  if ((candidate.patterns || []).includes(target)) return true;
  if (candidate.urlPattern === target) return true;
  if (typeof candidate.urlPattern === 'string' && candidate.urlPattern.split(/\s*,\s*/).includes(target)) return true;
  if (typeof candidate.fingerprint === 'string' && candidate.fingerprint.endsWith(`::${target}`)) return true;
  return (candidate.failingUrls || []).some((u) => pathOf(u) === target);
}

function readCandidates(evidenceDir, audit) {
  const file = join(evidenceDir, `candidates-${audit}.json`);
  if (!existsSync(file)) return { candidates: [], error: 'candidates file missing' };
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return { candidates: data.candidates || [], error: null };
  } catch (err) {
    return { candidates: [], error: String(err.message || err) };
  }
}

async function runSite(site, opts, expected) {
  const server = await startFixtureServer(site);
  const evidence = mkdtempSync(join(tmpdir(), `fwa-eval-${site}-`));
  const logs = [];
  const base = server.url + '/';
  const toolsArgs = opts.tools ? ['--tools', opts.tools] : [];
  try {
    logs.push(
      `crawl: ${JSON.stringify(await runScript('crawl.mjs', [base, '--out', evidence, '--delay', '0', '--max-pages', '100']))}`
    );
    logs.push(`soft404: ${JSON.stringify(await runScript('soft404.mjs', [base, '--out', evidence, '--delay', '0']))}`);
    logs.push(
      `browser: ${JSON.stringify(await runScript('browser.mjs', [base, '--out', evidence, ...toolsArgs, '--max-pages', '50']))}`
    );
    const perAudit = {};
    for (const audit of AUDITS) {
      const run = await runScript('analyze.mjs', [evidence, '--audit', audit, '--out', evidence]);
      const { candidates, error } = readCandidates(evidence, audit);
      const planted = site === 'broken' ? expected.defects.filter((d) => d.audit === audit) : [];
      const nonGap = planted.filter((d) => !d.knownGap);
      const found = new Set();
      const matchedCandidates = new Set();
      for (const entry of nonGap) {
        const idx = candidates.findIndex((c) => candidateMatches(c, entry));
        if (idx !== -1) {
          found.add(entry);
          matchedCandidates.add(idx);
        }
      }
      const falseAlarms = candidates.filter((c, idx) => !matchedCandidates.has(idx));
      const missed = planted.filter((d) => !found.has(d));
      perAudit[audit] = {
        planted: planted.length,
        found: found.size,
        missed: missed.length,
        falseAlarms: falseAlarms.length,
        missedList: missed,
        falseAlarmList: falseAlarms,
        analyzeCode: run.code,
        analyzeError: run.code === 2 && error ? `${error}: ${run.stderr.trim()}` : error,
        candidates,
      };
    }
    return { site, perAudit, logs, evidence };
  } finally {
    await server.close();
  }
}

function printSiteResult(result) {
  console.log(`\n=== ${result.site.toUpperCase()} SITE ===`);
  for (const audit of AUDITS) {
    const a = result.perAudit[audit];
    console.log(
      `audit ${audit}: planted=${a.planted} found=${a.found} missed=${a.missed} false alarms=${a.falseAlarms}` +
        (a.analyzeError ? ` [analyze: ${a.analyzeError}]` : '')
    );
    for (const miss of a.missedList) {
      console.log(`  MISSED ${miss.ruleId} ${miss.url} ${miss.description}${miss.knownGap ? ' [known gap]' : ''}`);
    }
    for (const fa of a.falseAlarmList) {
      console.log(`  FALSE-ALARM ${fa.ruleId} ${fa.fingerprint} failing=${JSON.stringify((fa.failingUrls || []).slice(0, 4))}`);
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const expected = JSON.parse(readFileSync(join(HERE, 'expected.json'), 'utf8'));
  const sites = opts.site === 'both' ? ['clean', 'broken'] : [opts.site];
  let failed = false;
  for (const site of sites) {
    const result = await runSite(site, opts, expected);
    printSiteResult(result);
    if (site === 'broken') {
      for (const audit of AUDITS) {
        const a = result.perAudit[audit];
        if (a.falseAlarms > 0 || a.missedList.some((d) => !d.knownGap)) failed = true;
      }
    } else {
      for (const audit of AUDITS) {
        if (result.perAudit[audit].falseAlarms > 0) failed = true;
      }
    }
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
