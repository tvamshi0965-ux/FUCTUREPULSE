import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';

export default function Monitoring() {
  const { selected } = useProject();
  const { user } = useAuth();
  const canManage = ['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER'].includes(user?.role ?? '');
  const [metrics, setMetrics] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [hours, setHours] = useState(24);
  const [showAlert, setShowAlert] = useState(false);
  const [alertForm, setAlertForm] = useState({ name: '', metric: 'error_rate', comparator: 'gt', threshold: 5, windowMinutes: 15, severity: 'WARNING' });

  const projectId = selected?.id;

  const load = useCallback(async () => {
    if (!projectId) { setLoading(false); return; }
    const [m, a, h] = await Promise.all([
      api.get(`/monitoring/projects/${projectId}/metrics?hours=${hours}`).catch(() => ({ data: null })),
      api.get(`/monitoring/projects/${projectId}/alerts`).catch(() => ({ data: [] })),
      api.get('/monitoring/health').catch(() => ({ data: null })),
    ]);
    setMetrics(m.data);
    setAlerts(a.data);
    setHealth(h.data);
    setLoading(false);
  }, [projectId, hours]);

  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const createAlert = async (e: FormEvent) => {
    e.preventDefault();
    await api.post(`/monitoring/projects/${projectId}/alerts`, alertForm);
    setShowAlert(false);
    load();
  };

  const deleteAlert = async (id: string) => {
    await api.delete(`/monitoring/alerts/${id}`);
    load();
  };

  if (loading) return <Spinner />;
  if (!projectId) return <EmptyState title="Select a project" />;

  const s = metrics?.summary;

  return (
    <div>
      <PageHeader
        title="Monitoring"
        subtitle="Live metrics computed from real evaluations and deployment telemetry."
        actions={
          <div className="flex gap-2 items-center">
            {[24, 72, 168].map((h) => (
              <button key={h} onClick={() => setHours(h)} className={`badge cursor-pointer ${hours === h ? 'bg-brand-600/30 text-brand-200 border border-brand-500/50' : 'bg-white/5 text-slate-400 border border-white/10'}`}>{h}h</button>
            ))}
            {canManage && <button className="btn-primary" onClick={() => setShowAlert(!showAlert)}>+ Alert rule</button>}
          </div>
        }
      />

      {health && (
        <div className="flex gap-3 mb-6 flex-wrap">
          <Badge tone={health.status === 'HEALTHY' ? 'green' : 'amber'}>{health.status}</Badge>
          <Badge tone="blue">{health.evaluations24h} evals/24h</Badge>
          <Badge tone="purple">{health.activeDeployments} active canaries</Badge>
          {health.criticalDeployments > 0 && <Badge tone="red">{health.criticalDeployments} critical</Badge>}
        </div>
      )}

      {showAlert && (
        <GlassCard className="mb-6">
          <form onSubmit={createAlert} className="grid sm:grid-cols-3 gap-4">
            <input className="input" placeholder="Rule name" required value={alertForm.name} onChange={(e) => setAlertForm({ ...alertForm, name: e.target.value })} />
            <select className="input" value={alertForm.metric} onChange={(e) => setAlertForm({ ...alertForm, metric: e.target.value })}>
              <option value="error_rate">Error rate %</option>
              <option value="latency_p95">Latency p95 ms</option>
              <option value="eval_latency">Eval latency ms</option>
              <option value="exposure_drop">Exposure drop</option>
            </select>
            <select className="input" value={alertForm.comparator} onChange={(e) => setAlertForm({ ...alertForm, comparator: e.target.value })}>
              <option value="gt">&gt; threshold</option>
              <option value="lt">&lt; threshold</option>
            </select>
            <input className="input" type="number" step="0.1" placeholder="Threshold" required value={alertForm.threshold} onChange={(e) => setAlertForm({ ...alertForm, threshold: Number(e.target.value) })} />
            <select className="input" value={alertForm.severity} onChange={(e) => setAlertForm({ ...alertForm, severity: e.target.value })}>
              <option>INFO</option><option>WARNING</option><option>CRITICAL</option>
            </select>
            <div className="flex gap-2">
              <button className="btn-primary">Create</button>
              <button type="button" className="btn-ghost" onClick={() => setShowAlert(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        {[
          ['Evaluations', s?.totalEvals ?? 0],
          ['Avg error rate', s?.avgErrorRate != null ? `${s.avgErrorRate.toFixed(2)}%` : '—'],
          ['Max error rate', s?.maxErrorRate != null ? `${s.maxErrorRate.toFixed(2)}%` : '—'],
          ['Avg latency', s?.avgLatencyMs != null ? `${s.avgLatencyMs.toFixed(0)}ms` : '—'],
          ['Active deployments', s?.activeDeployments ?? 0],
        ].map(([label, val]) => (
          <GlassCard key={label as string} className="!p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
            <p className="text-xl font-bold text-white mt-1">{val}</p>
          </GlassCard>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <GlassCard>
          <h3 className="font-semibold text-white mb-4">Evaluation volume & serve rate</h3>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={metrics?.evalSeries ?? []}>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="hour" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => v.slice(11, 16)} interval="preserveStartEnd" />
                <YAxis yAxisId="l" tick={{ fill: '#64748b', fontSize: 10 }} />
                <YAxis yAxisId="r" orientation="right" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => `${v}%`} domain={[0, 100]} />
                <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #ffffff20', borderRadius: 12, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="l" type="monotone" dataKey="evals" name="Evals" stroke="#5b72f2" dot={false} strokeWidth={2} />
                <Line yAxisId="r" type="monotone" dataKey="serveRate" name="Serve rate %" stroke="#22c55e" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-semibold text-white mb-4">Application error rate & latency</h3>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={metrics?.appSeries ?? []}>
                <CartesianGrid stroke="#ffffff10" vertical={false} />
                <XAxis dataKey="hour" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => v.slice(11, 16)} interval="preserveStartEnd" />
                <YAxis yAxisId="l" tick={{ fill: '#64748b', fontSize: 10 }} />
                <YAxis yAxisId="r" orientation="right" tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #ffffff20', borderRadius: 12, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="l" type="monotone" dataKey="errorRate" name="Error %" stroke="#ef4444" dot={false} strokeWidth={2} connectNulls />
                <Line yAxisId="r" type="monotone" dataKey="latencyMs" name="Latency ms" stroke="#f59e0b" dot={false} strokeWidth={2} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {(metrics?.appSeries ?? []).every((r: any) => r.errorRate === null && r.latencyMs === null) && (
            <p className="text-xs text-slate-500 mt-2">No application metrics yet — POST to <code className="font-mono">/api/projects/:id/flags/:flagId/deployments/:did/metrics</code> or report health on deployments.</p>
          )}
        </GlassCard>
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-white/5"><h3 className="font-semibold text-white">Alert rules</h3></div>
        {alerts.length === 0 ? <EmptyState title="No alert rules" hint="Create rules to watch error rate, latency, and exposure." /> : (
          <table className="table-base">
            <thead><tr><th>Name</th><th>Metric</th><th>Condition</th><th>Window</th><th>Severity</th><th>Last fired</th><th></th></tr></thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id}>
                  <td className="font-medium text-white">{a.name}</td>
                  <td className="font-mono text-xs">{a.metric}</td>
                  <td className="font-mono text-xs">{a.comparator === 'gt' ? '>' : '<'} {a.threshold}</td>
                  <td className="text-xs">{a.windowMinutes}m</td>
                  <td><Badge tone={a.severity === 'CRITICAL' ? 'red' : a.severity === 'WARNING' ? 'amber' : 'blue'}>{a.severity}</Badge></td>
                  <td className="text-xs text-slate-500">{a.lastFiredAt ? new Date(a.lastFiredAt).toLocaleString() : 'never'}</td>
                  <td>{canManage && <button className="text-red-400 text-xs hover:underline" onClick={() => deleteAlert(a.id)}>delete</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>
    </div>
  );
}
