export function normalizedDomainHost(hostname) {
  return String(hostname || '')
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

export function isSameSiteVariant(aRaw, bRaw) {
  let a;
  let b;
  try {
    a = new URL(aRaw);
    b = new URL(bRaw);
  } catch {
    return false;
  }
  const allowed = new Set(['http:', 'https:']);
  if (!allowed.has(a.protocol) || !allowed.has(b.protocol)) return false;
  if (normalizedDomainHost(a.hostname) !== normalizedDomainHost(b.hostname)) return false;
  return (a.port || '') === (b.port || '');
}
