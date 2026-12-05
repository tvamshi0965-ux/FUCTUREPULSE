// In-memory API metrics for the admin platform-health view.
// Real counters for this process; persisted rollups can be added later.
interface Bucket { count: number; errors: number; totalMs: number; maxMs: number }

const windowMs = 60 * 60 * 1000; // 1h rolling
let buckets: { start: number; bucket: Bucket }[] = [];
let totals = { requests: 0, errors: 0, totalMs: 0 };
let startedAt = Date.now();

function current(): Bucket {
  const now = Date.now();
  const start = Math.floor(now / windowMs) * windowMs;
  let b = buckets.find((x) => x.start === start);
  if (!b) {
    buckets = buckets.filter((x) => now - x.start < windowMs * 2);
    b = { start, bucket: { count: 0, errors: 0, totalMs: 0, maxMs: 0 } };
    buckets.push(b);
  }
  return b.bucket;
}

export function recordApiRequest(status: number, durationMs: number) {
  const b = current();
  b.count++;
  b.totalMs += durationMs;
  b.maxMs = Math.max(b.maxMs, durationMs);
  if (status >= 500) b.errors++;
  totals.requests++;
  totals.totalMs += durationMs;
  if (status >= 500) totals.errors++;
}

export function apiMetrics() {
  const b = current();
  const reqs = totals.requests || 1;
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    totalRequests: totals.requests,
    totalErrors: totals.errors,
    errorRate: totals.requests ? (totals.errors / totals.requests) * 100 : 0,
    avgResponseMs: totals.requests ? totals.totalMs / totals.requests : 0,
    lastHour: {
      requests: b.count,
      errors: b.errors,
      errorRate: b.count ? (b.errors / b.count) * 100 : 0,
      avgMs: b.count ? b.totalMs / b.count : 0,
      maxMs: b.maxMs,
    },
    reqsPerMinEstimate: totals.requests / Math.max(1, (Date.now() - startedAt) / 60000),
  };
}

export function apiMetricsMiddleware(req: any, res: any, next: any) {
  const start = performance.now();
  res.on('finish', () => {
    // Skip noisy/static and the metrics endpoint itself
    if (req.path === '/metrics' || req.path === '/health' || req.path === '/healthz' || req.path === '/readyz') return;
    recordApiRequest(res.statusCode, performance.now() - start);
  });
  next();
}
