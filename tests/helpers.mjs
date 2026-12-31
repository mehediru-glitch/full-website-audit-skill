import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '..');
export const scriptPath = (name) => join(repoRoot, 'scripts', name);

export function makeTempDir(prefix = 'fwa-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function startServer(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    const u = new URL(req.url, 'http://placeholder');
    let pathname;
    try {
      pathname = decodeURIComponent(u.pathname);
    } catch {
      pathname = u.pathname;
    }
    Promise.resolve(handler(req, res, { pathname, search: u.search, query: u.searchParams, rawUrl: req.url })).catch(
      (err) => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('handler error: ' + String(err && err.message));
      }
    );
  });
  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolvePromise({
        url: `http://127.0.0.1:${port}`,
        port,
        requests,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

export function sendHtml(res, body, { status = 200, headers = {} } = {}) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers });
  res.end(body);
}

export function sendRedirect(res, location, status = 302) {
  res.writeHead(status, { location });
  res.end();
}

export function runNode(args, { cwd = repoRoot, timeoutMs = 90000, env = {} } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function stripTimeFields(crawlEvidence) {
  const clone = JSON.parse(JSON.stringify(crawlEvidence));
  delete clone.generatedAt;
  for (const page of clone.pages || []) {
    delete page.ttfbMs;
    if (page.headers) delete page.headers.date;
    if (page.error === 'network' || page.error === 'timeout') delete page.errorMessage;
  }
  return clone;
}
