import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import KpiCard from '../components/admin/KpiCard';
import Modal from '../components/admin/Modal';
import { toast } from '../components/admin/Toast';

const STATUS_TONE: Record<string, any> = { IN_PROGRESS: 'amber', PAUSED: 'blue', PENDING_APPROVAL: 'purple', SCHEDULED: 'purple', COMPLETED: 'green', FAILED: 'red', ROLLED_BACK: 'red', CANCELLED: 'slate' };

export default function Deployments() {
  const [deployments, setDeployments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [env, setEnv] = useState('');
  const [detail, setDetail] = useState<any>(null);

  const load = useCallback(async () => {
    const r = await api.get('/dashboard/deployments', { params: { status, environment: env } });
    setDeployments(r.data); setLoading(false);
  }, [status, env]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  const act = async (d: any, action: string) => {
    const base = `/projects/${d.flag.projectId}/flags/${d.flag.id}/deployments/${d.id}`;
    const reason = action === 'rollback' ? prompt('Rollback reason:') ?? undefined : undefined;
    try {
      await api.post(`${base}/${action}`, { reason });
      toast(`Deployment ${action}d`, 'success');
      load();
      if (detail?.id === d.id) openDetail(d.id, d.flag.projectId, d.flag.id);
    } catch (e: any) {
      toast(e.response?.data?.error ?? 'Action failed', 'error');
    }
  };

  const openDetail = async (id: string, projectId: string, flagId: string) => {
    const [list, metrics] = await Promise.all([
      api.get(`/projects/${projectId}/flags/${flagId}/deployments`),
      api.get(`/projects/${projectId}/flags/${flagId}/deployments/${id}/metrics`).catch(() => ({ data: [] })),
    ]);
    const found = (list.data ?? []).find((d: any) => d.id === id);
    if (found) setDetail({ ...found, metrics: metrics.data });
  };

  const counts = deployments.reduce((m: any, d) => { m[d.status] = (m[d.status] ?? 0) + 1; return m; }, {});

  return (
    <div>
      <PageHeader title="Canary Deployments" subtitle="All progressive rollouts across your projects — pause, resume, approve, rollback." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Running" value={counts.IN_PROGRESS ?? 0} icon="⟳" tone="amber" />
        <KpiCard label="Awaiting approval" value={counts.PENDING_APPROVAL ?? 0} icon="✓" tone="purple" />
        <KpiCard label="Paused" value={counts.PAUSED ?? 0} icon="⏸" tone="blue" />
        <KpiCard label="Completed" value={counts.COMPLETED ?? 0} icon="✓" tone="green" />
      </div>

      <div className="flex flex-wrap gap-3 mb-5">
        <select className="input !w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED', 'COMPLETED', 'FAILED', 'ROLLED_BACK', 'CANCELLED'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="input !w-40" value={env} onChange={(e) => setEnv(e.target.value)}>
          <option value="">All envs</option>
          {['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => <option key={e}>{e}</option>)}
        </select>
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : deployments.length === 0 ? <EmptyState title="No deployments" hint="Start a canary from a flag's detail page." /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Flag</th><th>Project</th><th>Env</th><th>Stage</th><th>Status</th><th>Health</th><th>Risk</th><th>Owner</th><th>Started</th></tr></thead>
              <tbody>
                {deployments.map((d) => (
                  <tr key={d.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => openDetail(d.id, d.flag.projectId, d.flag.id)}>
                    <td className="font-mono text-brand-300">{d.flag?.key}</td>
                    <td className="text-xs text-slate-400">{d.flag?.project?.name}</td>
                    <td><Badge tone="blue">{d.environment}</Badge></td>
                    <td className="font-mono">{d.stagePercentage}%</td>
                    <td><Badge tone={STATUS_TONE[d.status]}>{d.status.replace('_', ' ')}</Badge></td>
                    <td><Badge tone={d.healthStatus === 'HEALTHY' ? 'green' : d.healthStatus === 'CRITICAL' ? 'red' : 'amber'}>{d.healthStatus.toLowerCase()}</Badge></td>
                    <td>{d.riskReport ? <Badge tone={d.riskReport.level === 'LOW' ? 'green' : 'amber'}>{d.riskReport.score}</Badge> : '—'}</td>
                    <td className="text-xs text-slate-500">{d.startedBy?.email ?? '—'}</td>
                    <td className="text-xs text-slate-500">{new Date(d.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.flag?.key} — ${detail.environment}` : ''} wide>
        {detail && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Status</p><Badge tone={STATUS_TONE[detail.status]}>{detail.status.replace('_', ' ')}</Badge></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Stage</p><p className="text-white font-semibold">{detail.stagePercentage}%</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Health</p><p className="text-white font-semibold">{detail.healthStatus}</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Thresholds</p><p className="text-white font-semibold">err {detail.errorRateThreshold}% · lat {detail.latencyThresholdMs}ms</p></div>
            </div>
            {detail.stages?.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Rollout timeline</p>
                <div className="flex gap-1.5">
                  {detail.stages.map((s: any) => (
                    <div key={s.id} className="flex-1 text-center">
                      <div className={`h-2 rounded-full mb-1 ${s.status === 'IN_PROGRESS' ? 'bg-amber-400' : s.status === 'PASSED' ? 'bg-emerald-500' : s.status === 'FAILED' ? 'bg-red-500' : 'bg-white/10'}`} />
                      <span className="text-[10px] font-mono text-slate-500">{s.stagePercentage}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {detail.metrics?.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Latest metrics</p>
                {detail.metrics.slice(0, 6).map((m: any) => (
                  <div key={m.id} className="flex justify-between text-xs text-slate-400 py-1 border-b border-white/5 last:border-0">
                    <span className="font-mono">{new Date(m.recordedAt).toLocaleTimeString()}</span>
                    <span>err {m.errorRate ?? '—'}% · lat {m.latencyMs ?? '—'}ms · reqs {m.requests ?? '—'}</span>
                  </div>
                ))}
              </div>
            )}
            {detail.riskReport?.explanation && (
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                <p className="text-[11px] font-semibold uppercase text-slate-500 mb-1">AI assessment — {detail.riskReport.level} ({detail.riskReport.score})</p>
                <p className="text-xs text-slate-400">{detail.riskReport.explanation}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-white/5">
              {detail.status === 'IN_PROGRESS' && <button className="btn-ghost !text-xs" onClick={() => act(detail, 'pause')}>Pause</button>}
              {detail.status === 'PAUSED' && <button className="btn-success !text-xs" onClick={() => act(detail, 'resume')}>Resume</button>}
              {detail.status === 'PENDING_APPROVAL' && <button className="btn-primary !text-xs" onClick={() => act(detail, 'approve')}>Approve</button>}
              {['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED'].includes(detail.status) && <button className="btn-danger !text-xs" onClick={() => act(detail, 'rollback')}>Rollback</button>}
              {['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED'].includes(detail.status) && <button className="btn-ghost !text-xs" onClick={() => act(detail, 'cancel')}>Cancel</button>}
              <Link to={`/projects/${detail.flag.projectId}/flags/${detail.flag.id}`} className="btn-ghost !text-xs">Open flag →</Link>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
