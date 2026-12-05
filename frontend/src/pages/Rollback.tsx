import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import KpiCard from '../components/admin/KpiCard';
import Modal from '../components/admin/Modal';

const STATUS_TONE: Record<string, any> = { IN_PROGRESS: 'amber', PAUSED: 'blue', PENDING_APPROVAL: 'purple', SCHEDULED: 'purple', COMPLETED: 'green', FAILED: 'red', ROLLED_BACK: 'red', CANCELLED: 'slate' };

export default function Rollback() {
  const [deployments, setDeployments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<any>(null);

  const load = useCallback(async () => {
    const r = await api.get('/dashboard/deployments', { params: { status: 'ROLLED_BACK' } });
    setDeployments(r.data); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const openDetail = async (d: any) => {
    const [list, metrics] = await Promise.all([
      api.get(`/projects/${d.flag.projectId}/flags/${d.flag.id}/deployments`),
      api.get(`/projects/${d.flag.projectId}/flags/${d.flag.id}/deployments/${d.id}/metrics`).catch(() => ({ data: [] })),
    ]);
    const found = (list.data ?? []).find((x: any) => x.id === d.id);
    if (found) setDetail({ ...found, metrics: metrics.data });
  };

  const auto = deployments.filter((d) => (d.rollbackReason ?? '').toLowerCase().includes('auto')).length;

  return (
    <div>
      <PageHeader title="Rollback Center" subtitle="Rolled-back deployments and recovery history across your projects." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Total rollbacks" value={deployments.length} icon="⟲" tone="red" />
        <KpiCard label="Automatic" value={auto} icon="⚙" tone="amber" />
        <KpiCard label="Manual/admin" value={deployments.length - auto} icon="☺" tone="blue" />
        <KpiCard label="Open incidents" value={0} icon="⚠" tone="violet" sub="linked incidents tracked separately" />
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : deployments.length === 0 ? <EmptyState title="No rollbacks" hint="Rolled-back deployments will appear here." /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Flag</th><th>Project</th><th>Env</th><th>Peak stage</th><th>Trigger</th><th>Reason</th><th>Initiated by</th><th>Rolled back</th></tr></thead>
              <tbody>
                {deployments.map((d) => (
                  <tr key={d.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => openDetail(d)}>
                    <td className="font-mono text-brand-300">{d.flag?.key}</td>
                    <td className="text-xs text-slate-400">{d.flag?.project?.name}</td>
                    <td><Badge tone="red">{d.environment}</Badge></td>
                    <td className="font-mono">{d.stagePercentage}%</td>
                    <td className="text-xs">{(d.rollbackReason ?? '').toLowerCase().includes('auto') ? <Badge tone="amber">auto</Badge> : <Badge tone="blue">manual</Badge>}</td>
                    <td className="text-xs text-slate-500 max-w-[220px] truncate">{d.rollbackReason ?? '—'}</td>
                    <td className="text-xs">{d.startedBy?.email ?? 'system'}</td>
                    <td className="text-xs text-slate-500">{d.rolledBackAt ? new Date(d.rolledBackAt).toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.flag?.key} — rollback details` : ''} wide>
        {detail && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Status</p><Badge tone={STATUS_TONE[detail.status]}>{detail.status.replace('_', ' ')}</Badge></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Environment</p><p className="text-white font-semibold">{detail.environment}</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Peak stage</p><p className="text-white font-semibold">{detail.stagePercentage}%</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Final health</p><p className="text-white font-semibold">{detail.healthStatus}</p></div>
            </div>
            {detail.rollbackReason && <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-sm text-red-200">Reason: {detail.rollbackReason}</div>}
            {detail.stages?.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Stage timeline</p>
                <div className="flex gap-1.5">
                  {detail.stages.map((s: any) => (
                    <div key={s.id} className="flex-1">
                      <div className={`h-2 rounded-full mb-1 ${s.status === 'IN_PROGRESS' ? 'bg-amber-400' : s.status === 'PASSED' ? 'bg-emerald-500' : s.status === 'FAILED' ? 'bg-red-500' : 'bg-white/10'}`} />
                      <p className="text-[10px] font-mono text-slate-500 text-center">{s.stagePercentage}%</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {detail.riskReport && (
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                <p className="text-[11px] font-semibold uppercase text-slate-500 mb-1">AI risk at launch</p>
                <p className="text-sm text-slate-300">Score {detail.riskReport.score}/100 — {detail.riskReport.level}</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
