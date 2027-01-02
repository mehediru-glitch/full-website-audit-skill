export const LIGHTHOUSE_METRICS = ['lcpMs', 'cls', 'tbtMs', 'fcpMs', 'ttfbMs'];
export const UNSTABLE_THRESHOLD_PCT = 20;
// Our own choice, not a Google/Lighthouse rule: a relative spread only counts when the absolute
// difference is at least this large, so tiny millisecond changes are not treated as unstable.
export const ABSOLUTE_MINIMUMS = { lcpMs: 100, cls: 0.02, tbtMs: 50, fcpMs: 100, ttfbMs: 50 };

const ABSOLUTE_MINIMUM_NOTE =
  'Our own choice: instability needs both a relative spread over 20% and an absolute range of at least ' +
  'lcpMs 100, cls 0.02, tbtMs 50, fcpMs 100, ttfbMs 50. "unstable" describes the measurement, not the website.';

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function medianOf(sorted) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function summarizeLighthouseRuns(runs) {
  const list = Array.isArray(runs) ? runs : [];
  const completed = list.filter((r) => r && r.ok === true && r.metrics && typeof r.metrics === 'object');
  const failedInputs = list.filter((r) => !r || r.ok !== true || !r.metrics);
  const metrics = {};
  let worstSpread = 0;
  let anyUnstableMetric = false;

  for (const metric of LIGHTHOUSE_METRICS) {
    const values = completed
      .map((r) => r.metrics[metric])
      .filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (values.length === 0) {
      metrics[metric] = null;
      continue;
    }
    const sorted = [...values].sort((a, b) => a - b);
    const median = medianOf(sorted);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const range = round(max - min, 3);
    const spreadPct = median > 0 ? round(((max - min) / median) * 100, 1) : 0;
    const absoluteMinimum = ABSOLUTE_MINIMUMS[metric];
    const unstableMetric = spreadPct > UNSTABLE_THRESHOLD_PCT && range >= absoluteMinimum;
    if (unstableMetric) anyUnstableMetric = true;
    if (spreadPct > worstSpread) worstSpread = spreadPct;
    metrics[metric] = {
      median: round(median, 3),
      min: round(min, 3),
      max: round(max, 3),
      range,
      spreadPct,
      absoluteMinimum,
      unstableMetric,
      samples: values.length,
    };
  }

  const benchmarkValues = completed
    .map((r) => r.benchmarkIndex)
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .map((v) => round(v, 1));
  const sortedBenchmark = [...benchmarkValues].sort((a, b) => a - b);
  const benchmarkIndex = {
    values: benchmarkValues,
    median: sortedBenchmark.length ? round(medianOf(sortedBenchmark), 1) : null,
  };

  const incomplete = failedInputs.length > 0 || completed.length === 0;
  const unstable = !incomplete && anyUnstableMetric;
  return {
    status: incomplete ? 'failed' : unstable ? 'unstable' : 'stable',
    unstable,
    thresholdPct: UNSTABLE_THRESHOLD_PCT,
    thresholds: {
      relativePct: UNSTABLE_THRESHOLD_PCT,
      absoluteMinimum: ABSOLUTE_MINIMUMS,
      note: ABSOLUTE_MINIMUM_NOTE,
    },
    worstSpreadPct: worstSpread,
    runsTotal: list.length,
    completedRuns: completed.length,
    failedRuns: failedInputs.length,
    failed: failedInputs.map((r, idx) => ({
      run: (r && r.run) || idx + 1,
      error: (r && r.error) || 'run failed',
    })),
    benchmarkIndex,
    metrics,
  };
}
