import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';
import KpiCard from '../../components/admin/KpiCard';
import Modal from '../../components/admin/Modal';
import { toast } from '../../components/admin/Toast';

export default function AdminRollback() {
  const [deployments, setDeployments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<any>(null);
  const [flags, setFlags] = useState<any[]>([]);
  const [showKill, setShowKill] = useState(false);
  const [killForm, setKillForm] = useState({ scope: 'project', id: '', environment: 'PRODUCTION', reason: '' });

  const load = useCallback(async () => {
    const [r, f] = await Promise.all([api.get('/v1/admin/deployments/rollback-history'), api.get('/v1/admin/flags')]);
    setDeployments(r.data); setFlags(f.data); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const openDetail = async (id: string) => {
    const r = await api.get(`/v1/admin/deployments/${id}`);
    setDetail(r.data);
  };

  const emergencyKill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirm(`EMERGENCY: engage kill switch on ${killForm.scope} in ${killForm.environment}?`)) return;
    const r = await api.post('/v1/admin/kill-switch', { scope: killForm.scope, id: killForm.id, environment: killForm.environment, action: 'engage', reason: killForm.reason || 'emergency rollback center' });
    toast(`Kill switch engaged — ${r.data.affected} flag configs disabled`, 'success');
    setShowKill(false);
  };

  const manualRollback = async (id: string) => {
    const reason = prompt('Rollback reason (logged):') ?? '';
    await api.post(`/v1/admin/deployments/${id}/rollback`, { reason });
    toast('Deployment rolled back', 'success');
    load();
  };

  const auto = deployments.filter((d) => (d.rollbackReason ?? '').includes('auto')).length;
  const manual = deployments.length - auto;

  return (
    <div>
      <PageHeader title="Rollback Center" subtitle="Emergency release management — rollback history and platform kill switches." actions={
        <button className="btn-danger" onClick={() => setShowKill(true)}>⚠ Emergency kill switch</button>
      } />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Total rollbacks" value={deployments.length} icon="⟲" tone="red" />
        <KpiCard label="Automatic" value={auto} icon="⚙" tone="amber" />
        <KpiCard label="Manual/admin" value={manual} icon="☺" tone="blue" />
        <KpiCard label="Kill switch" value={flags.filter((f: any) => f.environments?.some((e: any) => e.killSwitch)).length} icon="⛔" tone="red" sub="flags with engaged kill switch" />
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : deployments.length === 0 ? <EmptyState title="No rollbacks yet" hint="Rolled-back deployments will appear here." /> : (
          <table className="table-base">
            <thead><tr><th>Flag</th><th>Project / Org</th><th>Env</th><th>Was at</th><th>Reason</th><th>Owner</th><th>Rolled back</th><th /></tr></thead>
            <tbody>
              {deployments.map((d) => (
                <tr key={d.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => openDetail(d.id)}>
                  <td className="font-mono text-brand-300">{d.flag?.key}</td>
                  <td className="text-xs text-slate-400">{d.flag?.project?.name} · {d.flag?.project?.org?.name}</td>
                  <td><Badge tone="red">{d.environment}</Badge></td>
                  <td className="font-mono">{d.stagePercentage}%</td>
                  <td className="text-xs text-slate-500 max-w-[200px] truncate">{d.rollbackReason ?? '—'}</td>
                  <td className="text-xs">{d.startedBy?.email ?? 'system'}</td>
                  <td className="text-xs text-slate-500">{d.rolledBackAt ? new Date(d.rolledBackAt).toLocaleString() : '—'}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {d.status === 'IN_PROGRESS' && <button className="text-xs text-red-400 hover:underline" onClick={() => manualRollback(d.id)}>rollback</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>

      <Modal open={showKill} onClose={() => setShowKill(false)} title="Emergency kill switch" wide>
        <p className="text-sm text-slate-400 mb-4">Immediately disables flag evaluation for the selected scope. Every engagement is audit-logged and raises a CRITICAL security event.</p>
        <form onSubmit={emergencyKill} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <select className="input" value={killForm.scope} onChange={(e) => setKillForm({ ...killForm, scope: e.target.value })}>
              <option value="flag">Single flag</option>
              <option value="project">Project</option>
              <option value="organization">Organization</option>
              <option value="environment">Environment (global)</option>
            </select>
            <select className="input" value={killForm.environment} onChange={(e) => setKillForm({ ...killForm, environment: e.target.value })}>
              {['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => <option key={e}>{e}</option>)}
            </select>
          </div>
          <input className="input font-mono" placeholder="Target ID (flag/project/org) — or env name for environment scope" required value={killForm.id} onChange={(e) => setKillForm({ ...killForm, id: e.target.value })} />
          <input className="input" placeholder="Reason (required for audit)" value={killForm.reason} onChange={(e) => setKillForm({ ...killForm, reason: e.target.value })} />
          <div className="flex gap-2 justify-end pt-2">
            <button type="button" className="btn-ghost" onClick={() => setShowKill(false)}>Cancel</button>
            <button className="btn-danger">Engage kill switch</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `Deployment ${detail.id.slice(0, 8)} — ${detail.flag?.key}` : ''} wide>
        {detail && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Status</p><Badge tone={detail.status === 'ROLLED_BACK' ? 'red' : 'slate'}>{detail.status}</Badge></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Environment</p><p className="text-white font-semibold">{detail.environment}</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Peak stage</p><p className="text-white font-semibold">{detail.stagePercentage}%</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Health</p><p className="text-white font-semibold">{detail.healthStatus}</p></div>
            </div>
            {detail.rollbackReason && <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-sm text-red-200">Rollback reason: {detail.rollbackReason}</div>}
            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Stage timeline</p>
              <div className="flex gap-1.5">
                {(detail.stages ?? []).map((s: any) => (
                  <div key={s.id} className="flex-1">
                    <div className={`h-2 rounded-full ${s.status === 'FAILED' ? 'bg-red-500' : s.status === 'PASSED' ? 'bg-emerald-500' : s.status === 'IN_PROGRESS' ? 'bg-amber-400' : 'bg-white/10'}`} />
                    <p className="text-[10px] font-mono text-slate-500 text-center mt-1">{s.stagePercentage}%</p>
                  </div>
                ))}
              </div>
            </div>
            {detail.riskReport && (
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                <p className="text-[11px] font-semibold uppercase text-slate-500 mb-1">AI risk at analysis</p>
                <p className="text-sm text-slate-300">Score {detail.riskReport.score}/100 — {detail.riskReport.level}</p>
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <button className="btn-danger !text-xs" onClick={() => { setDetail(null); manualRollback(detail.id); }}>Force rollback</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
