import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner } from '../../components/ui';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';

const TT = { background: '#0b1120', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 11 };

export default function AdminMonitoring() {
  const [health, setHealth] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const [h, a] = await Promise.all([api.get('/v1/admin/platform-health'), api.get('/v1/admin/analytics?days=7')]);
      setHealth(h.data); setAnalytics(a.data); setLoading(false);
    };
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  if (loading) return <Spinner />;
  const api = health.api;

  const services = [
    { name: 'FeaturePulse API', type: 'backend', status: api.errorRate < 5 ? 'HEALTHY' : 'DEGRADED', detail: `${api.totalRequests} reqs · ${api.avgResponseMs.toFixed(0)}ms avg` },
    { name: 'PostgreSQL', type: 'database', status: health.database.ok ? 'HEALTHY' : 'CRITICAL', detail: `${health.database.latencyMs}ms` },
    { name: 'Redis', type: 'cache', status: health.redis.ok ? 'HEALTHY' : 'OFFLINE', detail: health.redis.status },
    { name: 'AI Service', type: 'ai', status: health.ai.configured ? 'HEALTHY' : 'DEGRADED', detail: `${health.ai.provider}${health.ai.configured ? '' : ' (heuristic fallback)'}` },
  ];
  const tone = (s: string) => s === 'HEALTHY' ? 'green' : s === 'DEGRADED' ? 'amber' : 'red';

  return (
    <div>
      <PageHeader title="Infrastructure Health" subtitle="Live service status, API metrics, and 7-day activity." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <GlassCard className="!p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">Requests</p><p className="text-2xl font-bold text-white mt-1">{api.totalRequests.toLocaleString()}</p><p className="text-[11px] text-slate-500">{api.reqsPerMinEstimate.toFixed(1)}/min</p></GlassCard>
        <GlassCard className="!p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">Error rate</p><p className={`text-2xl font-bold mt-1 ${api.errorRate > 5 ? 'text-red-400' : 'text-emerald-400'}`}>{api.errorRate.toFixed(2)}%</p><p className="text-[11px] text-slate-500">{api.totalErrors} errors</p></GlassCard>
        <GlassCard className="!p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">Avg latency</p><p className="text-2xl font-bold text-white mt-1">{api.avgResponseMs.toFixed(0)}ms</p><p className="text-[11px] text-slate-500">p-max {api.lastHour.maxMs.toFixed(0)}ms (1h)</p></GlassCard>
        <GlassCard className="!p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">Uptime</p><p className="text-2xl font-bold text-white mt-1">{Math.floor(api.uptimeSeconds / 3600)}h {Math.floor((api.uptimeSeconds % 3600) / 60)}m</p><p className="text-[11px] text-slate-500">this process</p></GlassCard>
      </div>

      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        <GlassCard className="lg:col-span-1">
          <h3 className="font-semibold text-white mb-4">Service health</h3>
          <div className="space-y-3">
            {services.map((s) => (
              <div key={s.name} className="flex items-center justify-between rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5">
                <div>
                  <p className="text-sm text-white">{s.name}</p>
                  <p className="text-[11px] text-slate-500">{s.type} · {s.detail}</p>
                </div>
                <Badge tone={tone(s.status) as any}>{s.status.toLowerCase()}</Badge>
              </div>
            ))}
          </div>
        </GlassCard>
        <GlassCard className="lg:col-span-2">
          <h3 className="font-semibold text-white mb-1">Platform activity — 7 days</h3>
          <p className="text-xs text-slate-500 mb-4">Evaluations & deployments</p>
          <div className="h-64">
            <ResponsiveContainer>
              <AreaChart data={analytics.series}>
                <defs>
                  <linearGradient id="gm1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5b72f2" stopOpacity={0.35} /><stop offset="100%" stopColor="#5b72f2" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gm2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip contentStyle={TT} />
                <Area type="monotone" dataKey="evaluations" stroke="#5b72f2" fill="url(#gm1)" strokeWidth={2} name="Evaluations" />
                <Area type="monotone" dataKey="deployments" stroke="#22d3ee" fill="url(#gm2)" strokeWidth={2} name="Deployments" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      <GlassCard>
        <h3 className="font-semibold text-white mb-3">Prometheus & Grafana</h3>
        <p className="text-sm text-slate-400">Scrape endpoint: <code className="text-brand-300 font-mono">GET /metrics</code> — import <code className="text-brand-300 font-mono">infrastructure/grafana/dashboard.json</code> into Grafana. Config: <code className="text-brand-300 font-mono">infrastructure/prometheus/prometheus.yml</code>.</p>
      </GlassCard>
    </div>
  );
}
