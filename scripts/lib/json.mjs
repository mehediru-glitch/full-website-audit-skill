import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertSafeOutputDir } from './safety.mjs';

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object' && value.constructor === Object) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sortValue(value[k])])
    );
  }
  return value;
}

export function stableStringify(value, space = 2) {
  return JSON.stringify(sortValue(value), null, space);
}

export function writeEvidence(outDir, filename, payload, { allowPublicOut = false } = {}) {
  assertSafeOutputDir(outDir, allowPublicOut);
  mkdirSync(outDir, { recursive: true });
  const target = join(outDir, filename);
  writeFileSync(target, stableStringify(payload) + '\n', 'utf8');
  return target;
}

export function utcNow() {
  return new Date().toISOString();
}
