export function normalizeUrlForFingerprint(raw) {
  if (!raw) return '';
  let u;
  try {
    u = new URL(raw, 'http://placeholder.invalid');
  } catch {
    return String(raw).trim().toLowerCase();
  }
  const host = u.host.toLowerCase();
  let pathname = u.pathname || '/';
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
  return host + pathname;
}

export function normalizeFileForFingerprint(file) {
  if (!file) return '';
  return String(file)
    .replace(/\\/g, '/')
    .replace(/:\d+(?::\d+)?\s*$/, '')
    .replace(/^\.\//, '')
    .replace(/\/+/g, '/')
    .trim();
}

export function locationForFingerprint(finding) {
  if (finding.urlPattern) return String(finding.urlPattern);
  if (finding.url) return normalizeUrlForFingerprint(finding.url);
  if (finding.file) return normalizeFileForFingerprint(finding.file);
  return '';
}

export function fingerprint(ruleId, finding) {
  return `${ruleId}::${locationForFingerprint(finding)}`;
}

export function evidenceFinding({ ruleId, urlPattern, url, title, severity = 'P2', evidence, fix }) {
  const base = { ruleId, urlPattern, url };
  return {
    ruleId,
    fingerprint: fingerprint(ruleId, base),
    title,
    severity,
    urlPattern: urlPattern || null,
    url: url || null,
    evidence: evidence || null,
    fix: fix || null,
  };
}
