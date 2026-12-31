import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

export function toolRoots(toolsDir) {
  const roots = [];
  const dirs = [];
  if (toolsDir) dirs.push(resolve(toolsDir));
  if (process.env.FWA_TOOLS_DIR) dirs.push(resolve(process.env.FWA_TOOLS_DIR));
  for (const part of String(process.env.NODE_PATH || '').split(delimiter).filter(Boolean)) dirs.push(resolve(part));
  for (const dir of dirs) {
    roots.push(dir, join(dir, 'node_modules'));
  }
  return roots;
}

export function findToolPackage(name, { toolsDir } = {}) {
  for (const root of toolRoots(toolsDir)) {
    for (const candidate of [join(root, name), join(root, 'node_modules', name)]) {
      const pkgFile = join(candidate, 'package.json');
      if (!existsSync(pkgFile)) continue;
      try {
        const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
        if (!pkg.name || pkg.name === name) return { dir: candidate, version: pkg.version || null, pkg };
      } catch {
        /* ignore malformed package.json */
      }
    }
  }
  return null;
}

export function loadToolPackage(name, opts = {}) {
  const found = findToolPackage(name, opts);
  if (!found) return null;
  const require = createRequire(import.meta.url);
  try {
    const mod = require(found.dir);
    return { mod, dir: found.dir, version: found.version, pkg: found.pkg };
  } catch (err) {
    const main = found.pkg.main ? join(found.dir, found.pkg.main) : join(found.dir, 'index.js');
    try {
      const mod = require(main);
      return { mod, dir: found.dir, version: found.version, pkg: found.pkg };
    } catch {
      return { mod: null, dir: found.dir, version: found.version, pkg: found.pkg, error: String(err.message || err) };
    }
  }
}

export function missingToolMessage(name, purpose) {
  return (
    `Optional tool "${name}" was not found (${purpose}).\n` +
    `Nothing was downloaded or installed.\n` +
    `To enable it, install it into a separate tools folder — never into the audited project or this repo:\n` +
    `  mkdir -p "<tools-folder>" && cd "<tools-folder>" && npm init -y && npm install ${name}\n` +
    `  then re-run with --tools "<tools-folder>"\n` +
    `Package download size is not checked by this script; query it with: npm view ${name} dist.unpackedSize dist.tarball\n` +
    `Core scripts keep working with zero dependencies.`
  );
}

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';

function browserCandidates() {
  if (WIN) {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    return [
      { name: 'chrome', paths: [join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'), local && join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')].filter(Boolean) },
      { name: 'edge', paths: [join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), local && join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe')].filter(Boolean) },
    ];
  }
  if (MAC) {
    return [
      { name: 'chrome', paths: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] },
      { name: 'edge', paths: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] },
    ];
  }
  return [
    { name: 'chrome', paths: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'] },
    { name: 'edge', paths: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'] },
  ];
}

export function detectInstalledBrowser() {
  for (const entry of browserCandidates()) {
    for (const path of entry.paths) {
      if (path && existsSync(path)) return { name: entry.name, path };
    }
  }
  return null;
}
