export const ROBOTS_AGENT_TOKEN = 'full-website-audit-crawler';

function patternToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\\\$$/, '$');
  const anchored = pattern.endsWith('$');
  const body = pattern.endsWith('$') ? escaped.slice(0, -1) : escaped;
  return new RegExp('^' + body + (anchored ? '$' : ''));
}

export function parseRobots(text, agentToken = ROBOTS_AGENT_TOKEN) {
  const lines = String(text || '').split(/\r?\n/);
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasUserAgent = false;

  for (let raw of lines) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (!lastWasUserAgent || !current) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasUserAgent = true;
      continue;
    }
    lastWasUserAgent = false;
    if (!current) continue;
    if (key === 'allow' || key === 'disallow') {
      if (value === '') continue;
      current.rules.push({ type: key, pattern: value });
    } else if (key === 'crawl-delay') {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) current.crawlDelay = parsed;
    }
  }

  const token = agentToken.toLowerCase();
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)));
  const chosen = specific.length > 0 ? specific : groups.filter((g) => g.agents.includes('*'));
  const rules = [];
  let crawlDelay = null;
  for (const g of chosen) {
    rules.push(...g.rules);
    if (crawlDelay === null && g.crawlDelay !== null) crawlDelay = g.crawlDelay;
  }

  const compiled = rules.map((r) => ({
    type: r.type,
    pattern: r.pattern,
    length: r.pattern.replace(/\$$/, '').length,
    regex: patternToRegex(r.pattern),
  }));

  function isAllowed(pathWithQuery) {
    let best = null;
    for (const rule of compiled) {
      if (!rule.regex.test(pathWithQuery)) continue;
      if (
        !best ||
        rule.length > best.length ||
        (rule.length === best.length && rule.type === 'allow' && best.type !== 'allow')
      ) {
        best = rule;
      }
    }
    return !best || best.type === 'allow';
  }

  return { groups, rules: compiled, crawlDelay, sitemaps: [...new Set(sitemaps)], isAllowed };
}
