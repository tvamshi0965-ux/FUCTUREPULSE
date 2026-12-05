import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { PageHeader, GlassCard, StatCard, Spinner, EmptyState, Badge, EnvBadge } from '../components/ui';
import { useProject } from '../context/ProjectContext';
import { getSocket } from '../lib/socket';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar, PieChart, Pie, Cell, Legend,
} from 'recharts';

const COLORS = ['#5b72f2', '#8b5cf6', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4'];
const RANGES = [7, 14, 30];

const tooltipStyle = {
  background: '#0f172a',
  border: '1px solid #ffffff20',
  borderRadius: 12,
  fontSize: 12,
};

export default function Analytics() {
  const { projectId: pid } = useParams();
  const { selected } = useProject();
  const projectId = pid ?? selected?.id ?? '';

  const [overview, setOverview] = useState<any>(null);
  const [series, setSeries] = useState<any[]>([]);
  const [flagStats, setFlagStats] = useState<any[]>([]);
  const [deployments, setDeployments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [env, setEnv] = useState('');
  const [days, setDays] = useState(14);

  const load = useCallback(async () => {
    if (!projectId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [o, s, f, d] = await Promise.all([
        api.get(`/projects/${projectId}/analytics/overview`),
        api.get(`/projects/${projectId}/analytics/exposures?days=${days}${env ? `&environment=${env}` : ''}`),
        api.get(`/projects/${projectId}/analytics/flags?days=${days}`),
        api.get(`/projects/${projectId}/analytics/deployments`),
      ]);
      setOverview(o.data); setSeries(s.data); setFlagStats(f.data); setDeployments(d.data);
    } finally {
      setLoading(false);
    }
  }, [projectId, env, days]);

  useEffect(() => { load(); }, [load]);

  // Live refresh when flags/deployments change
  useEffect(() => {
    if (!projectId) return;
    const s = getSocket();
    const handler = () => load();
    s.on('flag:changed', handler);
    s.on('deployment:changed', handler);
    return () => { s.off('flag:changed', handler); s.off('deployment:changed', handler); };
  }, [projectId, load]);

  const derived = useMemo(() => {
    if (!overview) return null;
    const statusCounts = overview.deploymentsByStatus ?? {};
    const pieData = Object.entries(statusCounts).map(([name, value]) => ({ name: name.replace('_', ' '), value: value as number }));
    const activeCanaries = deployments.filter((d) => d.status === 'IN_PROGRESS').length;
    const rolledBack = statusCounts.ROLLED_BACK ?? 0;
    const completed = statusCounts.COMPLETED ?? 0;
    const successRate = overview.totalDeployments ? ((completed / overview.totalDeployments) * 100) : 0;

    // Rollout distribution across env configs (bucketed)
    const buckets = [
      { range: '0% (off)', count: 0 }, { range: '1–24%', count: 0 }, { range: '25–49%', count: 0 },
      { range: '50–99%', count: 0 }, { range: '100%', count: 0 },
    ];
    for (const f of flagStats) {
      for (const e of f.environments ?? []) {
        const p = e.rolloutPercentage;
        if (!e.enabled || e.killSwitch || p === 0) buckets[0].count++;
        else if (p < 25) buckets[1].count++;
        else if (p < 50) buckets[2].count++;
        else if (p < 100) buckets[3].count++;
        else buckets[4].count++;
      }
    }

    const totals = series.reduce((a, b) => ({ served: a.served + b.served, total: a.total + b.total }), { served: 0, total: 0 });
    const serveRate = totals.total ? (totals.served / totals.total) * 100 : 0;

    const envBreakdown = ['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => {
      const cfgs = flagStats.flatMap((f) => (f.environments ?? []).filter((c: any) => c.environment === e));
      const enabled = cfgs.filter((c: any) => c.enabled && !c.killSwitch).length;
      return { env: e, enabled, total: cfgs.length };
    });

    const topFlags = [...flagStats].sort((a, b) => b.exposures - a.exposures).slice(0, 8);
    return { pieData, activeCanaries, rolledBack, successRate, buckets, serveRate, envBreakdown, topFlags };
  }, [overview, flagStats, series, deployments]);

  if (loading && !overview) return <Spinner />;
  if (!projectId) return <EmptyState title="Select a project" hint="Pick a project from the Projects page first." />;

  return (
    <div>
      <PageHeader
        title="Analytics"
        subtitle={selected ? `${selected.name} — evaluations, rollouts, and deployment health` : 'Project analytics'}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <select className="input !w-auto" value={env} onChange={(e) => setEnv(e.target.value)}>
              <option value="">All environments</option>
              {['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => <option key={e}>{e}</option>)}
            </select>
            <div className="flex rounded-xl border border-white/10 overflow-hidden">
              {RANGES.map((r) => (
                <button
                  key={r}
                  onClick={() => setDays(r)}
                  className={`px-3 py-2 text-xs font-semibold transition ${days === r ? 'bg-brand-600/40 text-brand-100' : 'bg-white/[0.04] text-slate-400 hover:bg-white/[0.08]'}`}
                >
                  {r}d
                </button>
              ))}
            </div>
          </div>
        }
      />

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4 mb-6">
        <StatCard label="Flags" value={overview?.totalFlags ?? 0} icon="🚩" />
        <StatCard label={`Evaluations (${days}d)`} value={(overview?.totalExposures ?? 0).toLocaleString()} icon="⚡" />
        <StatCard label="Serve rate" value={`${(derived?.serveRate ?? 0).toFixed(1)}%`} icon="🎯" sub="of all evaluations" />
        <StatCard label="Active canaries" value={derived?.activeCanaries ?? 0} icon="🚀" sub="in progress now" />
        <StatCard label="Deploy success" value={`${(derived?.successRate ?? 0).toFixed(0)}%`} icon="✅" sub={`${derived?.rolledBack ?? 0} rolled back`} />
        <StatCard label="Avg rollout" value={`${overview?.avgRolloutPercentage ?? 0}%`} icon="�" />
      </div>

      <div className="grid lg:grid-cols-3 gap-6 mb-6">
        {/* Evaluations time series */}
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-white">Evaluations over time</h3>
              <p className="text-xs text-slate-500">Total SDK evaluations vs. flags served ON</p>
            </div>
            <div className="flex gap-3 text-xs text-slate-400">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-500" />Total</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />Served</span>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="gTot" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#5b72f2" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#5b72f2" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gSrv" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22c55e" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#22c55e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} />
                <YAxis tick={{ fill: '#64748b', fontSize: 11 }} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="total" name="Evaluations" stroke="#5b72f2" fill="url(#gTot)" strokeWidth={2} />
                <Area type="monotone" dataKey="served" name="Served" stroke="#22c55e" fill="url(#gSrv)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        {/* Deployment outcomes donut */}
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Deployment outcomes</h3>
          <p className="text-xs text-slate-500 mb-2">All-time status breakdown</p>
          {derived && derived.pieData.length > 0 ? (
            <div className="h-72">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={derived.pieData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3}>
                    {derived.pieData.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState title="No deployments yet" />}
        </GlassCard>
      </div>

      <div className="grid lg:grid-cols-3 gap-6 mb-6">
        {/* Top flags */}
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Top flags by exposure</h3>
          <p className="text-xs text-slate-500 mb-4">Evaluations in selected range</p>
          {derived && derived.topFlags.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={derived.topFlags} layout="vertical" margin={{ left: 8 }}>
                  <CartesianGrid stroke="#ffffff10" horizontal={false} />
                  <XAxis type="number" tick={{ fill: '#64748b', fontSize: 11 }} allowDecimals={false} />
                  <YAxis type="category" dataKey="key" tick={{ fill: '#94a3b8', fontSize: 11 }} width={104} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="exposures" name="Evaluations" fill="#5b72f2" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState title="No evaluations yet" />}
        </GlassCard>

        {/* Rollout distribution */}
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Rollout distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Env configs bucketed by exposure %</p>
          {derived && derived.buckets.some((b) => b.count > 0) ? (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={derived.buckets} margin={{ left: -18 }}>
                  <CartesianGrid stroke="#ffffff10" vertical={false} />
                  <XAxis dataKey="range" tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#64748b', fontSize: 11 }} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Env configs" radius={[6, 6, 0, 0]}>
                    {derived.buckets.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState title="No env configs" />}
        </GlassCard>

        {/* Environment health */}
        <GlassCard>
          <h3 className="font-semibold text-white mb-4">Environment coverage</h3>
          <div className="space-y-3">
            {derived?.envBreakdown.map((e: any) => (
              <div key={e.env} className="flex items-center gap-3">
                <EnvBadge env={e.env} />
                <div className="flex-1 h-2 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-500 to-emerald-500"
                    style={{ width: e.total ? `${(e.enabled / e.total) * 100}%` : '0%' }}
                  />
                </div>
                <span className="text-xs font-mono text-slate-400 w-20 text-right">{e.enabled}/{e.total} on</span>
              </div>
            ))}
          </div>
          <div className="mt-6 pt-4 border-t border-white/[0.07]">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">Per-flag serve rate</h4>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {flagStats.map((f) => (
                <div key={f.id} className="flex items-center gap-3">
                  <code className="font-mono text-[11px] text-brand-300 w-32 truncate">{f.key}</code>
                  <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${f.serveRate}%` }} />
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 w-10 text-right">{f.serveRate.toFixed(0)}%</span>
                </div>
              ))}
              {flagStats.length === 0 && <EmptyState title="No flags" />}
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Deployments table */}
      <GlassCard className="!p-0 overflow-hidden">
        <div className="px-5 pt-5 pb-3 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-white">Deployment history</h3>
            <p className="text-xs text-slate-500">Latest 100 canary deployments</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr><th>Flag</th><th>Env</th><th>Stage</th><th>Status</th><th>Health</th><th>Started</th><th>Outcome</th></tr>
            </thead>
            <tbody>
              {deployments.map((d) => (
                <tr key={d.id}>
                  <td className="font-mono text-brand-300">{d.flag?.key ?? '—'}</td>
                  <td><EnvBadge env={d.environment} /></td>
                  <td className="font-mono">{d.stagePercentage}%</td>
                  <td><Badge tone={d.status === 'COMPLETED' ? 'green' : d.status === 'IN_PROGRESS' ? 'amber' : d.status === 'ROLLED_BACK' ? 'red' : 'slate'}>{d.status.replace('_', ' ')}</Badge></td>
                  <td><Badge tone={d.healthStatus === 'HEALTHY' ? 'green' : d.healthStatus === 'CRITICAL' ? 'red' : d.healthStatus === 'DEGRADED' ? 'amber' : 'slate'}>{d.healthStatus.toLowerCase()}</Badge></td>
                  <td className="text-slate-500 text-xs whitespace-nowrap">{new Date(d.createdAt).toLocaleString()}</td>
                  <td className="text-xs text-slate-500 max-w-[180px] truncate">
                    {d.status === 'ROLLED_BACK' ? (d.rollbackReason ?? 'rolled back') : d.status === 'COMPLETED' ? 'fully rolled out' : '—'}
                  </td>
                </tr>
              ))}
              {deployments.length === 0 && <tr><td colSpan={7}><EmptyState title="No deployments" /></td></tr>}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
}
