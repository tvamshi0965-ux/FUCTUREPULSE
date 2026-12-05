import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { useAuth } from '../context/AuthContext';
import { GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import KpiCard from '../components/admin/KpiCard';
import { getSocket } from '../lib/socket';
import { AreaChart, Area, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';

const TT = { background: '#0b1120', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 11 };

export default function Dashboard() {
  const { selected, projects } = useProject();
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [o, act] = await Promise.all([
        api.get('/dashboard/overview'),
        api.get('/dashboard/activity?limit=10'),
      ]);
      setData(o.data);
      setActivity(act.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    const s = getSocket();
    const handler = () => load();
    s.on('flag:changed', handler);
    s.on('deployment:changed', handler);
    return () => { s.off('flag:changed', handler); s.off('deployment:changed', handler); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) return <Spinner label="Loading workspace…" />;
  if (!data) return <EmptyState title="Couldn't load dashboard" hint="Check your connection and try again." />;

  const d = data;
  const depSpark = d.series.map((s: any) => s.deployments);

  const firstName = user?.name?.split(' ')[0] ?? 'there';

  return (
    <div>
      {/* Welcome */}
      <div className="relative overflow-hidden rounded-3xl glass p-6 sm:p-8 mb-6">
        <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-brand-600/20 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-violet-600/15 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-400 mb-1">{new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">Welcome back, {firstName}</h1>
            <p className="text-sm text-slate-400 mt-1">Monitor your features, manage releases, and ship confidently.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            {selected ? `${selected.name} · live` : 'Workspace'}
          </div>
        </div>
      </div>

      {/* KPI grid — 8 cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <KpiCard label="My Projects" value={d.projects.total} icon="◫" tone="blue" to="/projects" delay={0}
          sub={<>{d.projects.active} active · {projects.length} total</>} />
        <KpiCard label="Feature Flags" value={d.flags.total} icon="⚑" tone="green" to="/flags" delay={0.05}
          sub={<>{d.flags.enabled} enabled somewhere</>} />
        <KpiCard label="Active Deployments" value={d.deployments.inProgress + d.deployments.paused + d.deployments.pendingApproval} icon="⟳" tone="amber" to="/deployments" delay={0.1}
          sub={<>{d.deployments.inProgress} running · {d.deployments.pendingApproval} awaiting approval</>} spark={depSpark} />
        <KpiCard label="Successful Releases" value={d.deployments.completed} icon="✓" tone="cyan" to="/deployments" delay={0.15}
          sub={<>success rate {d.deployments.successRate.toFixed(0)}%</>} />
        <KpiCard label="Rollback Events" value={d.deployments.rolledBack} icon="⟲" tone="red" to="/rollback" delay={0.2}
          sub={<>{d.deployments.failed} failed/rolled back</>} />
        <KpiCard label="AI Intelligence" value={d.infrastructure.riskReports} icon="◉" tone="violet" to="/risk" delay={0.25}
          sub="risk analyses run" />
        <KpiCard label="A/B Experiments" value={d.experiments.running} icon="⚗" tone="purple" to="/experiments" delay={0.3}
          sub={<>{d.experiments.total} total</>} />
        <KpiCard label="Infrastructure" value={d.infrastructure.healthyClusters} icon="☸" tone="cyan" to="/monitoring" delay={0.35}
          sub={<>{d.incidents.open} open incidents · {Object.values(d.infrastructure.pipelines ?? {}).reduce((s: number, v: any) => s + (v as number), 0)} pipeline runs</>} />
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div><h3 className="font-semibold text-white">Platform activity</h3><p className="text-xs text-slate-500">Evaluations vs deployments — 30 days</p></div>
            <Badge tone="blue">30d</Badge>
          </div>
          <div className="h-60">
            <ResponsiveContainer>
              <AreaChart data={d.series}>
                <defs>
                  <linearGradient id="uEval" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5b72f2" stopOpacity={0.4} /><stop offset="100%" stopColor="#5b72f2" stopOpacity={0} /></linearGradient>
                  <linearGradient id="uDep" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.4} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => v.slice(5)} interval={6} />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip contentStyle={TT} />
                <Area type="monotone" dataKey="evaluations" stroke="#5b72f2" fill="url(#uEval)" strokeWidth={2} name="Evaluations" />
                <Area type="monotone" dataKey="deployments" stroke="#22d3ee" fill="url(#uDep)" strokeWidth={2} name="Deployments" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Evaluations</h3>
          <p className="text-xs text-slate-500 mb-3">Flag serves — last 24h / 30d</p>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3 text-center">
              <p className="text-xl font-bold text-white">{d.evaluations.last24h.toLocaleString()}</p>
              <p className="text-[10px] text-slate-500 uppercase">24h</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3 text-center">
              <p className="text-xl font-bold text-white">{d.evaluations.last30d.toLocaleString()}</p>
              <p className="text-[10px] text-slate-500 uppercase">30d</p>
            </div>
          </div>
          <div className="h-24">
            <ResponsiveContainer>
              <LineChart data={d.series.slice(-14)}>
                <XAxis dataKey="day" hide />
                <YAxis hide />
                <Tooltip contentStyle={TT} />
                <Line type="monotone" dataKey="evaluations" stroke="#a78bfa" dot={false} strokeWidth={2} name="Evals" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        {/* Activity feed */}
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-white">Recent activity</h3>
            <Link to="/audit-logs" className="text-xs text-brand-400 hover:underline">Audit log →</Link>
          </div>
          <div className="space-y-2 max-h-[320px] overflow-y-auto">
            {activity.length === 0 && <p className="text-sm text-slate-600 text-center py-8">No recent activity.</p>}
            {activity.map((a, i) => (
              <div key={i} className="flex items-start gap-3 text-xs">
                <span className={`mt-1 h-2 w-2 rounded-full shrink-0 ${a.type === 'notification' ? 'bg-amber-400' : 'bg-brand-400'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-slate-300"><span className="font-mono text-[11px] text-slate-500">{a.action}</span> — {a.actor}</p>
                  {a.detail && <p className="text-slate-600 font-mono text-[10px] truncate">{JSON.stringify(a.detail).slice(0, 90)}</p>}
                </div>
                <span className="text-[10px] text-slate-600 shrink-0">{new Date(a.at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Quick actions + team */}
        <div className="space-y-5">
          <GlassCard>
            <h3 className="font-semibold text-white mb-3">Quick actions</h3>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { to: selected ? `/projects/${selected.id}/flags/new` : '/projects', label: 'New flag', icon: '🚩' },
                { to: '/deployments', label: 'Deployments', icon: '⟳' },
                { to: '/experiments', label: 'Experiments', icon: '⚗' },
                { to: '/risk', label: 'Risk analysis', icon: '◉' },
              ].map((a) => (
                <Link key={a.to} to={a.to} className="glass !rounded-xl p-3.5 hover:border-brand-500/40 transition flex flex-col gap-1.5">
                  <span className="text-xl">{a.icon}</span>
                  <span className="text-xs font-medium text-slate-200">{a.label}</span>
                </Link>
              ))}
            </div>
          </GlassCard>
          <GlassCard>
            <h3 className="font-semibold text-white mb-3">Team</h3>
            <div className="space-y-2">
              {(d.recentUsers ?? []).slice(0, 5).map((u: any) => (
                <div key={u.id} className="flex items-center gap-2.5 text-xs">
                  <div className="h-7 w-7 rounded-full bg-white/[0.07] flex items-center justify-center text-[10px] font-bold text-slate-300">{u.name?.[0]}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-slate-300 truncate">{u.name}</p>
                    <p className="text-slate-600 truncate">{u.role}</p>
                  </div>
                </div>
              ))}
              <Link to="/team" className="block text-xs text-brand-400 hover:underline pt-1">Manage team →</Link>
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
