import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner } from '../../components/ui';
import KpiCard from '../../components/admin/KpiCard';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';

const TT = { background: '#0b1120', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 11 };

export default function AdminAnalytics() {
  const [data, setData] = useState<any>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.get(`/v1/admin/analytics?days=${days}`).then((r) => { setData(r.data); setLoading(false); });
  }, [days]);

  if (!data) return <Spinner />;

  const totals = data.series.reduce((s: any, x: any) => ({
    evaluations: s.evaluations + x.evaluations,
    deployments: s.deployments + x.deployments,
    users: s.users + x.users,
    auditEvents: s.auditEvents + x.auditEvents,
  }), { evaluations: 0, deployments: 0, users: 0, auditEvents: 0 });

  return (
    <div>
      <PageHeader title="Platform Analytics" subtitle="Time-series metrics across evaluations, deployments, users, and audit events." actions={
        <div className="flex gap-1 rounded-xl bg-white/[0.04] border border-white/[0.08] p-1">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${days === d ? 'bg-red-600/25 text-red-200' : 'text-slate-400 hover:text-white'}`}>{d}d</button>
          ))}
        </div>
      } />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Evaluations" value={totals.evaluations} icon="⚡" tone="blue" />
        <KpiCard label="Deployments" value={totals.deployments} icon="⟳" tone="cyan" />
        <KpiCard label="New users" value={totals.users} icon="☺" tone="violet" />
        <KpiCard label="Audit events" value={totals.auditEvents} icon="≡" tone="amber" />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <GlassCard className="lg:col-span-2">
          <h3 className="font-semibold text-white mb-1">Activity timeline</h3>
          <p className="text-xs text-slate-500 mb-4">Evaluations, deployments, registrations, and audit events per day</p>
          {loading ? <Spinner /> : (
            <div className="h-72">
              <ResponsiveContainer>
                <AreaChart data={data.series}>
                  <defs>
                    <linearGradient id="ga1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5b72f2" stopOpacity={0.35} /><stop offset="100%" stopColor="#5b72f2" stopOpacity={0} /></linearGradient>
                    <linearGradient id="ga2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
                    <linearGradient id="ga3" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#a78bfa" stopOpacity={0.35} /><stop offset="100%" stopColor="#a78bfa" stopOpacity={0} /></linearGradient>
                    <linearGradient id="ga4" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fbbf24" stopOpacity={0.3} /><stop offset="100%" stopColor="#fbbf24" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid stroke="#ffffff10" vertical={false} />
                  <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => v.slice(5)} interval={Math.floor(days / 10)} />
                  <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                  <Tooltip contentStyle={TT} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area type="monotone" dataKey="evaluations" stroke="#5b72f2" fill="url(#ga1)" strokeWidth={2} name="Evaluations" />
                  <Area type="monotone" dataKey="deployments" stroke="#22d3ee" fill="url(#ga2)" strokeWidth={2} name="Deployments" />
                  <Area type="monotone" dataKey="users" stroke="#a78bfa" fill="url(#ga3)" strokeWidth={2} name="Users" />
                  <Area type="monotone" dataKey="auditEvents" stroke="#fbbf24" fill="url(#ga4)" strokeWidth={1.5} name="Audit events" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-3">Deployment outcomes</h3>
          <div className="space-y-2">
            {Object.entries(data.deploymentOutcomes ?? {}).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between text-sm">
                <Badge tone={k === 'COMPLETED' ? 'green' : k === 'ROLLED_BACK' || k === 'FAILED' ? 'red' : 'slate'}>{k.replace('_', ' ')}</Badge>
                <span className="font-mono text-slate-300">{v as number}</span>
              </div>
            ))}
            {Object.keys(data.deploymentOutcomes ?? {}).length === 0 && <p className="text-sm text-slate-600">No deployments yet.</p>}
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-3">Flag types</h3>
          <div className="space-y-2">
            {Object.entries(data.flagTypes ?? {}).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between text-sm">
                <Badge tone="blue">{k}</Badge>
                <span className="font-mono text-slate-300">{v as number}</span>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-3">AI risk levels</h3>
          <div className="space-y-2">
            {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((l) => (
              <div key={l} className="flex items-center justify-between text-sm">
                <Badge tone={l === 'LOW' ? 'green' : l === 'MEDIUM' ? 'amber' : 'red'}>{l}</Badge>
                <span className="font-mono text-slate-300">{(data.riskLevels?.[l] as number) ?? 0}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
