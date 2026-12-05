import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';
import type { Deployment } from '../../types';

const STATUS_TONE: Record<string, any> = { IN_PROGRESS: 'amber', PAUSED: 'blue', PENDING_APPROVAL: 'purple', SCHEDULED: 'purple', COMPLETED: 'green', FAILED: 'red', ROLLED_BACK: 'red', CANCELLED: 'slate' };

export default function AdminDeployments() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [env, setEnv] = useState('');
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<any>(null);

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/deployments', { params: { status, environment: env, q } });
    setDeployments(r.data); setLoading(false);
  }, [status, env, q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const act = async (id: string, action: string) => {
    const reason = action === 'rollback' ? prompt('Rollback reason:') ?? undefined : undefined;
    await api.post(`/v1/admin/deployments/${id}/${action}`, { reason });
    load(); openDetail(id);
  };

  const openDetail = async (id: string) => {
    const r = await api.get(`/v1/admin/deployments/${id}`);
    setDetail(r.data);
  };

  return (
    <div>
      <PageHeader title="Deployment Management" subtitle="Platform-wide canary control — pause, resume, cancel, rollback any deployment." />

      <div className="flex flex-wrap gap-3 mb-5">
        <input className="input !w-56" placeholder="Search flag key…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input !w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED', 'COMPLETED', 'FAILED', 'ROLLED_BACK', 'CANCELLED'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="input !w-40" value={env} onChange={(e) => setEnv(e.target.value)}>
          <option value="">All envs</option>
          {['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => <option key={e}>{e}</option>)}
        </select>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <GlassCard className="!p-0 overflow-hidden lg:col-span-2">
          {loading ? <Spinner /> : deployments.length === 0 ? <EmptyState title="No deployments" /> : (
            <table className="table-base">
              <thead><tr><th>Flag</th><th>Project / Org</th><th>Env</th><th>Stage</th><th>Status</th><th>Health</th><th>Risk</th><th>Started</th></tr></thead>
              <tbody>
                {deployments.map((d: any) => (
                  <tr key={d.id} className={`cursor-pointer ${detail?.id === d.id ? 'bg-brand-600/10' : ''}`} onClick={() => openDetail(d.id)}>
                    <td className="font-mono text-brand-300">{d.flag?.key}</td>
                    <td className="text-xs text-slate-400">{d.flag?.project?.name} · {d.flag?.project?.orgId?.slice(0, 8)}</td>
                    <td><Badge tone="blue">{d.environment}</Badge></td>
                    <td className="font-mono">{d.stagePercentage}%</td>
                    <td><Badge tone={STATUS_TONE[d.status]}>{d.status.replace('_', ' ')}</Badge></td>
                    <td><Badge tone={d.healthStatus === 'HEALTHY' ? 'green' : d.healthStatus === 'CRITICAL' ? 'red' : 'amber'}>{d.healthStatus.toLowerCase()}</Badge></td>
                    <td>{d.riskReport ? <Badge tone={d.riskReport.level === 'LOW' ? 'green' : 'amber'}>{d.riskReport.score}</Badge> : '—'}</td>
                    <td className="text-xs text-slate-500">{new Date(d.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>

        <div>
          {!detail ? <GlassCard><EmptyState title="Select a deployment" hint="Stages, metrics, approvals, and admin controls appear here." /></GlassCard> : (
            <GlassCard>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-mono font-semibold text-brand-300">{detail.flag?.key}</h3>
                  <p className="text-xs text-slate-500">{detail.flag?.project?.name} · {detail.flag?.project?.org?.name}</p>
                </div>
                <Badge tone={STATUS_TONE[detail.status]}>{detail.status.replace('_', ' ')}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs mb-4">
                <p className="text-slate-400">Env: <b className="text-slate-200">{detail.environment}</b></p>
                <p className="text-slate-400">Stage: <b className="text-slate-200">{detail.stagePercentage}%</b></p>
                <p className="text-slate-400">Health: <b className={detail.healthStatus === 'CRITICAL' ? 'text-red-400' : 'text-slate-200'}>{detail.healthStatus}</b></p>
                <p className="text-slate-400">Owner: <b className="text-slate-200">{detail.startedBy?.email ?? '—'}</b></p>
              </div>
              {detail.riskReport && (
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 mb-4">
                  <p className="text-xs font-semibold uppercase text-slate-500 mb-1">AI risk</p>
                  <p className="text-sm"><Badge tone={detail.riskReport.level === 'LOW' ? 'green' : 'amber'}>{detail.riskReport.level} · {detail.riskReport.score}/100</Badge></p>
                  {detail.riskReport.explanation && <p className="text-xs text-slate-500 mt-2 line-clamp-3">{detail.riskReport.explanation}</p>}
                </div>
              )}
              {detail.stages?.length > 0 && (
                <div className="mb-4">
                  <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Stages</p>
                  <div className="flex gap-1">
                    {detail.stages.map((s: any) => (
                      <div key={s.id} className="flex-1 text-center">
                        <div className={`h-1.5 rounded-full mb-1 ${s.status === 'IN_PROGRESS' ? 'bg-amber-400' : s.status === 'PASSED' ? 'bg-emerald-500' : s.status === 'FAILED' ? 'bg-red-500' : 'bg-white/10'}`} />
                        <span className="text-[10px] font-mono text-slate-500">{s.stagePercentage}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {detail.metrics?.length > 0 && (
                <div className="mb-4">
                  <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Latest metrics</p>
                  {detail.metrics.slice(0, 5).map((m: any) => (
                    <div key={m.id} className="flex justify-between text-xs text-slate-400 py-0.5">
                      <span className="font-mono">{new Date(m.recordedAt).toLocaleTimeString()}</span>
                      <span>err {m.errorRate ?? '—'}% · lat {m.latencyMs ?? '—'}ms</span>
                    </div>
                  ))}
                </div>
              )}
              {['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED'].includes(detail.status) && (
                <div className="flex flex-wrap gap-2 pt-3 border-t border-white/5">
                  {detail.status === 'IN_PROGRESS' && <button className="btn-ghost !text-xs" onClick={() => act(detail.id, 'pause')}>Pause</button>}
                  {detail.status === 'PAUSED' && <button className="btn-success !text-xs" onClick={() => act(detail.id, 'resume')}>Resume</button>}
                  <button className="btn-danger !text-xs" onClick={() => act(detail.id, 'rollback')}>Rollback</button>
                  <button className="btn-ghost !text-xs" onClick={() => act(detail.id, 'cancel')}>Cancel</button>
                </div>
              )}
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}
