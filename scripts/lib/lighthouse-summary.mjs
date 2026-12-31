export const LIGHTHOUSE_METRICS = ['lcpMs', 'cls', 'tbtMs', 'fcpMs', 'ttfbMs'];
export const UNSTABLE_THRESHOLD_PCT = 20;

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function summarizeLighthouseRuns(runs) {
  const list = Array.isArray(runs) ? runs : [];
  const completed = list.filter((r) => r && r.ok === true && r.metrics && typeof r.metrics === 'object');
  const failedInputs = list.filter((r) => !r || r.ok !== true || !r.metrics);
  const metrics = {};
  let worstSpread = 0;

  for (const metric of LIGHTHOUSE_METRICS) {
    const values = completed.map((r) => r.metrics[metric]).filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (values.length === 0) {
      metrics[metric] = null;
      continue;
    }
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const spreadPct = median > 0 ? round(((max - min) / median) * 100, 1) : 0;
    if (spreadPct > worstSpread) worstSpread = spreadPct;
    metrics[metric] = { median: round(median, 3), min, max, spreadPct, samples: values.length };
  }

  const incomplete = failedInputs.length > 0 || completed.length === 0;
  const unstable = !incomplete && worstSpread > UNSTABLE_THRESHOLD_PCT;
  return {
    status: incomplete ? 'failed' : unstable ? 'unstable' : 'stable',
    unstable,
    thresholdPct: UNSTABLE_THRESHOLD_PCT,
    worstSpreadPct: worstSpread,
    runsTotal: list.length,
    completedRuns: completed.length,
    failedRuns: failedInputs.length,
    failed: failedInputs.map((r, idx) => ({
      run: (r && r.run) || idx + 1,
      error: (r && r.error) || 'run failed',
    })),
    metrics,
  };
}
