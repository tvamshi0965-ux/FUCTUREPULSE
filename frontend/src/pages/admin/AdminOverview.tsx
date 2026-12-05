import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { GlassCard, Badge, Spinner } from '../../components/ui';
import KpiCard from '../../components/admin/KpiCard';
import { AreaChart, Area, LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';

const TT = { background: '#0b1120', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 11 };
const CHART_COLORS = ['#5b72f2', '#22d3ee', '#a78bfa', '#34d399', '#fbbf24', '#f87171'];

export default function AdminOverview() {
  const [d, setD] = useState<any>(null);
  const [a, setA] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);

  useEffect(() => {
    const load = async () => {
      const [dd, aa, hh, act] = await Promise.all([
        api.get('/v1/admin/dashboard'),
        api.get('/v1/admin/analytics?days=30'),
        api.get('/v1/admin/platform-health'),
        api.get('/v1/admin/activity?limit=10'),
      ]);
      setD(dd.data); setA(aa.data); setHealth(hh.data); setActivity(act.data);
    };
    load();
    const t = setInterval(load, 45000);
    return () => clearInterval(t);
  }, []);

  if (!d || !a) return <Spinner label="Loading platform overview…" />;

  const growthSpark = d.userGrowth.map((g: any) => g.users);
  const evalSpark = a.series.map((s: any) => s.evaluations);
  const depSpark = a.series.map((s: any) => s.deployments);
  const outcomes = Object.entries(a.deploymentOutcomes ?? {}).map(([name, value]) => ({ name: name.replace('_', ' '), value: value as number }));
  const outcomeTotal = outcomes.reduce((s, o) => s + o.value, 0) || 1;
  const completedPct = Math.round(((a.deploymentOutcomes?.COMPLETED ?? 0) / outcomeTotal) * 100);
  const riskData = Object.entries(a.riskLevels ?? {}).map(([name, value]) => ({ name, value: value as number }));
  const flagDist = Object.entries(a.flagTypes ?? {}).map(([name, value]) => ({ name, value: value as number }));
  const svcHealth = [
    { name: 'PostgreSQL', ok: health?.database?.ok, detail: `${health?.database?.latencyMs ?? '—'}ms` },
    { name: 'Redis', ok: health?.redis?.ok, detail: health?.redis?.status?.slice(0, 20) },
    { name: 'AI Service', ok: !!health?.ai?.configured, detail: health?.ai?.provider },
    { name: 'API', ok: health?.api?.errorRate < 5, detail: `${health?.api?.errorRate?.toFixed(1)}% err` },
  ];
  const healthyCount = svcHealth.filter((s) => s.ok).length;

  return (
    <div>
      {/* Welcome */}
      <div className="relative overflow-hidden rounded-3xl glass p-6 sm:p-8 mb-6">
        <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-red-600/20 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-brand-600/15 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-red-400 mb-1">{new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">Welcome back, Administrator</h1>
            <p className="text-sm text-slate-400 mt-1">Monitor, manage, and secure your FeaturePulse platform.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            Real-time monitoring active · refreshed {new Date().toLocaleTimeString()}
          </div>
        </div>
      </div>

      {/* KPI grid — 8 cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Total Users" value={d.users.total} icon="☺" tone="blue" to="/admin/users" delay={0}
          sub={<>{d.users.active30d} active · {d.users.suspended} suspended</>}
          spark={growthSpark} />
        <KpiCard label="Organizations" value={d.orgs.total} icon="▣" tone="violet" to="/admin/organizations" delay={0.05}
          sub={<>{d.orgs.active} active tenants</>} />
        <KpiCard label="Projects" value={d.projects.total} icon="◫" tone="cyan" to="/admin/projects" delay={0.1}
          sub={<>{d.projects.active} active</>} />
        <KpiCard label="Feature Flags" value={d.flags.active} icon="⚑" tone="green" to="/admin/flags" delay={0.15}
          sub={<>{d.flags.total} total · {d.flags.active} enabled somewhere</>} />
        <KpiCard label="Deployments" value={d.deployments.total} icon="⟳" tone="amber" to="/admin/deployments" delay={0.2}
          sub={<>{d.deployments.inProgress + d.deployments.paused} running · {d.deployments.completed} done</>} spark={depSpark} />
        <KpiCard label="Rollbacks" value={d.deployments.rolledBack} icon="⟲" tone="red" to="/admin/rollback" delay={0.25}
          sub={<>success rate {d.deployments.successRate.toFixed(0)}%</>} />
        <KpiCard label="AI Intelligence" value={d.infrastructure.riskReports} icon="◉" tone="violet" to="/admin/ai" delay={0.3}
          sub={<>risk reports generated</>} />
        <KpiCard label="Infrastructure" value={healthyCount} icon="☸" tone="cyan" to="/admin/monitoring" delay={0.35}
          sub={<>of {svcHealth.length} services healthy · {d.infrastructure.healthyClusters} k8s clusters</>} />
      </div>

      {/* Charts row 1 */}
      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div><h3 className="font-semibold text-white">Platform activity</h3><p className="text-xs text-slate-500">Evaluations vs deployments — last 30 days</p></div>
            <Badge tone="blue">30d</Badge>
          </div>
          <div className="h-60">
            <ResponsiveContainer>
              <AreaChart data={a.series}>
                <defs>
                  <linearGradient id="gEval" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5b72f2" stopOpacity={0.4} /><stop offset="100%" stopColor="#5b72f2" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gDep" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.4} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => v.slice(5)} interval={6} />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip contentStyle={TT} />
                <Area type="monotone" dataKey="evaluations" stroke="#5b72f2" fill="url(#gEval)" strokeWidth={2} name="Evaluations" />
                <Area type="monotone" dataKey="deployments" stroke="#22d3ee" fill="url(#gDep)" strokeWidth={2} name="Deployments" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Deployment outcomes</h3>
          <p className="text-xs text-slate-500 mb-2">{completedPct}% completed</p>
          <div className="h-44 relative">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={outcomes} dataKey="value" innerRadius={45} outerRadius={70} paddingAngle={3} strokeWidth={0}>
                  {outcomes.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={TT} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-xl font-bold text-white">{completedPct}%</span>
              <span className="text-[10px] text-slate-500">success</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
            {outcomes.map((o, i) => (
              <span key={o.name} className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />{o.name} ({o.value})
              </span>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Charts row 2 */}
      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">User growth</h3>
          <p className="text-xs text-slate-500 mb-3">New registrations — 30d</p>
          <div className="h-44">
            <ResponsiveContainer>
              <LineChart data={d.userGrowth}>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 9 }} tickFormatter={(v) => v.slice(5)} interval={6} />
                <YAxis tick={{ fill: '#64748b', fontSize: 9 }} allowDecimals={false} />
                <Tooltip contentStyle={TT} />
                <Line type="monotone" dataKey="users" stroke="#a78bfa" dot={false} strokeWidth={2} name="New users" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Flag type distribution</h3>
          <p className="text-xs text-slate-500 mb-3">By data type</p>
          <div className="h-44">
            <ResponsiveContainer>
              <BarChart data={flagDist} layout="vertical" margin={{ left: 8, right: 8 }}>
                <CartesianGrid stroke="#ffffff10" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#64748b', fontSize: 9 }} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} width={60} />
                <Tooltip contentStyle={TT} />
                <Bar dataKey="value" fill="#34d399" radius={[0, 6, 6, 0]} name="Flags" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-1">AI risk distribution</h3>
          <p className="text-xs text-slate-500 mb-3">Risk reports by level</p>
          <div className="h-44">
            <ResponsiveContainer>
              <BarChart data={riskData} layout="vertical" margin={{ left: 8, right: 8 }}>
                <CartesianGrid stroke="#ffffff10" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#64748b', fontSize: 9 }} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} width={60} />
                <Tooltip contentStyle={TT} />
                <Bar dataKey="value" radius={[0, 6, 6, 0]} name="Reports">
                  {riskData.map((r, i) => <Cell key={i} fill={['#34d399', '#fbbf24', '#fb923c', '#f87171'][['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].indexOf(r.name)] ?? '#5b72f2'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* Bottom row: infra + activity */}
      <div className="grid lg:grid-cols-3 gap-5">
        <GlassCard>
          <h3 className="font-semibold text-white mb-4">Infrastructure health</h3>
          <div className="space-y-3">
            {svcHealth.map((s) => (
              <div key={s.name} className="flex items-center justify-between">
                <span className="text-sm text-slate-300">{s.name}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-slate-500">{s.detail}</span>
                  <Badge tone={s.ok ? 'green' : 'red'}>{s.ok ? 'healthy' : 'down'}</Badge>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-4 border-t border-white/5 grid grid-cols-3 gap-2 text-center">
            <div><p className="text-lg font-bold text-white">{d.api.totalRequests.toLocaleString()}</p><p className="text-[10px] text-slate-500 uppercase">API reqs</p></div>
            <div><p className="text-lg font-bold text-amber-400">{d.api.avgResponseMs.toFixed(0)}ms</p><p className="text-[10px] text-slate-500 uppercase">avg latency</p></div>
            <div><p className="text-lg font-bold text-red-400">{d.api.errorRate.toFixed(1)}%</p><p className="text-[10px] text-slate-500 uppercase">error rate</p></div>
          </div>
        </GlassCard>

        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-white">Recent activity</h3>
            <Link to="/admin/activity" className="text-xs text-brand-400 hover:underline">View all →</Link>
          </div>
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto">
            {activity.map((a, i) => (
              <div key={i} className="flex items-start gap-3 text-xs group">
                <span className={`mt-1 h-2 w-2 rounded-full shrink-0 ${a.type === 'login' ? 'bg-blue-400' : 'bg-red-400/80'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-slate-300"><span className="font-mono text-[11px] text-slate-500">{a.action}</span> — {a.actor}</p>
                  {a.detail && <p className="text-slate-600 font-mono text-[10px] truncate">{JSON.stringify(a.detail).slice(0, 80)}</p>}
                </div>
                <span className="text-[10px] text-slate-600 shrink-0">{new Date(a.at).toLocaleTimeString()}</span>
              </div>
            ))}
            {activity.length === 0 && <p className="text-sm text-slate-600 text-center py-8">No recent activity.</p>}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
