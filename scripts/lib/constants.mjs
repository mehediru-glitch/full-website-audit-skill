export const VERSION = '2.0.0';

export const USER_AGENT =
  'full-website-audit-crawler/2.0.0 (+https://github.com/mehediru-glitch/full-website-audit-skill)';

export const DEFAULTS = {
  delayMs: 1000,
  maxPages: 500,
  timeoutMs: 15000,
  maxBytes: 5 * 1024 * 1024,
  redirectLimit: 10,
  stopAfterServerErrors: 3,
  maxSitemaps: 20,
};

export const EXIT = { OK: 0, PROBLEMS: 1, ERROR: 2 };

export const RULE_IDS = {
  soft404: 'R07-SOFT404',
  redirectChain: 'R07-REDIRECT-CHAIN',
  redirectLoop: 'R07-REDIRECT-LOOP',
  redirectOffsite: 'R07-REDIRECT-OFFSITE',
  status4xx: 'R07-STATUS-4XX',
  status5xx: 'R07-STATUS-5XX',
  robotsBlocksSelf: 'R07-ROBOTS-BLOCKS-SELF',
  sitemapOrphan: 'R07-SITEMAP-ORPHAN',
  jsonLdParse: 'R13-JSONLD-PARSE',
};
