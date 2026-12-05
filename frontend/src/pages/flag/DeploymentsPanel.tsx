import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { GlassCard, Badge, EmptyState } from '../../components/ui';
import type { Deployment, Environment, FeatureFlag } from '../../types';

const STAGES = [5, 10, 25, 50, 75, 100];
const APPROVERS = ['SUPER_ADMIN', 'ADMIN', 'RELEASE_MANAGER', 'DEVOPS_ENGINEER'];

export default function DeploymentsPanel({ projectId, flag, deployments, onChange }: {
  projectId: string; flag: FeatureFlag; deployments: Deployment[]; onChange: () => void;
}) {
  const { user } = useAuth();
  const canWrite = user?.role !== 'VIEWER' && user?.role !== undefined;
  const canApprove = APPROVERS.includes(user?.role ?? '');
  const [env, setEnv] = useState<Environment>('PRODUCTION');
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (d: Deployment, action: string, body?: any) => {
    setBusy(d.id);
    try {
      await api.post(`/projects/${projectId}/flags/${flag.id}/deployments/${d.id}/${action}`, body ?? {});
      onChange();
    } finally { setBusy(null); }
  };

  const start = async (stage: number) => {
    setBusy('new');
    try {
      await api.post(`/projects/${projectId}/flags/${flag.id}/deployments`, { environment: env, stagePercentage: stage });
      onChange();
    } finally { setBusy(null); }
  };

  const advance = (d: Deployment, stage: number) => act(d, 'advance', { stagePercentage: stage });
  const rollback = (d: Deployment) => {
    const reason = prompt('Rollback reason (optional):') ?? undefined;
    act(d, 'rollback', { reason });
  };
  const health = (d: Deployment, status: string) => act(d, 'health', { status });

  const statusTone = (s: Deployment['status']) =>
    s === 'IN_PROGRESS' ? 'amber' : s === 'COMPLETED' ? 'green' : ['ROLLED_BACK', 'FAILED', 'CANCELLED'].includes(s) ? 'red' : s === 'PAUSED' ? 'blue' : 'purple';
  const healthTone = (h: Deployment['healthStatus']) =>
    h === 'HEALTHY' ? 'green' : h === 'DEGRADED' ? 'amber' : h === 'CRITICAL' ? 'red' : 'slate';

  return (
    <GlassCard>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold text-white">Canary deployments</h3>
          <p className="text-xs text-slate-500">Staged rollouts with pause/resume, approvals, health checks, metrics, and instant rollback.</p>
        </div>
        {canWrite && (
          <div className="flex items-center gap-2">
            <select className="input !w-auto !py-1.5 !px-3 !text-xs" value={env} onChange={(e) => setEnv(e.target.value as Environment)}>
              {(['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'] as const).map((e) => <option key={e}>{e}</option>)}
            </select>
            <span className="text-xs text-slate-500">start at</span>
            {STAGES.map((s) => (
              <button key={s} disabled={busy === 'new'} onClick={() => start(s)} className="btn-primary !py-1.5 !px-3 !text-xs">{s}%</button>
            ))}
          </div>
        )}
      </div>

      {!deployments?.length ? (
        <EmptyState title="No deployments yet" hint="Pick an environment and a stage above to start a canary." />
      ) : (
        <div className="space-y-3">
          {deployments.map((d) => (
            <div key={d.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={statusTone(d.status)}>{d.status.replace('_', ' ')}</Badge>
                <span className="font-mono text-sm text-slate-200">{d.stagePercentage}%</span>
                <Badge tone="blue">{d.environment}</Badge>
                <Badge tone={healthTone(d.healthStatus)}>health: {d.healthStatus.toLowerCase()}</Badge>
                {d.requiresApproval && <Badge tone="purple">approval required</Badge>}
                {d.riskReport && <Badge tone={d.riskReport.level === 'LOW' ? 'green' : d.riskReport.level === 'MEDIUM' ? 'amber' : 'red'}>risk {d.riskReport.score}</Badge>}
                <span className="text-xs text-slate-500">{new Date(d.createdAt).toLocaleString()}</span>
                {d.startedBy && <span className="text-xs text-slate-500">by {d.startedBy.name}</span>}
                <div className="flex-1" />
                {d.status === 'PENDING_APPROVAL' && canApprove && (
                  <div className="flex items-center gap-1.5">
                    <button disabled={busy === d.id} onClick={() => act(d, 'approve', { note: prompt('Approval note (optional):') ?? undefined })} className="btn-success !py-1 !px-2.5 !text-[11px]">Approve</button>
                    <button disabled={busy === d.id} onClick={() => act(d, 'reject', { note: prompt('Rejection reason:') ?? undefined })} className="btn-danger !py-1 !px-2.5 !text-[11px]">Reject</button>
                  </div>
                )}
                {d.status === 'IN_PROGRESS' && canWrite && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {STAGES.filter((s) => s > d.stagePercentage && s < 100).map((s) => (
                      <button key={s} disabled={busy === d.id} onClick={() => advance(d, s)} className="btn-ghost !py-1 !px-2.5 !text-[11px]">→ {s}%</button>
                    ))}
                    <button disabled={busy === d.id} onClick={() => act(d, 'pause')} className="btn-ghost !py-1 !px-2.5 !text-[11px]">Pause</button>
                    <button disabled={busy === d.id} onClick={() => rollback(d)} className="btn-danger !py-1 !px-2.5 !text-[11px]">Rollback</button>
                    <button disabled={busy === d.id} onClick={() => act(d, 'cancel')} className="btn-ghost !py-1 !px-2.5 !text-[11px] text-red-400">Cancel</button>
                  </div>
                )}
                {d.status === 'PAUSED' && canWrite && (
                  <div className="flex items-center gap-1.5">
                    <button disabled={busy === d.id} onClick={() => act(d, 'resume')} className="btn-success !py-1 !px-2.5 !text-[11px]">Resume</button>
                    <button disabled={busy === d.id} onClick={() => rollback(d)} className="btn-danger !py-1 !px-2.5 !text-[11px]">Rollback</button>
                  </div>
                )}
                {canWrite && (
                  <select
                    className="input !w-auto !py-1 !px-2 !text-[11px]"
                    value={d.healthStatus}
                    onChange={(e) => health(d, e.target.value)}
                  >
                    {['HEALTHY', 'DEGRADED', 'CRITICAL', 'UNKNOWN'].map((h) => <option key={h}>{h}</option>)}
                  </select>
                )}
                <Link to="/risk" className="text-[11px] text-brand-400 hover:underline">risk →</Link>
              </div>
              {d.rollbackReason && <p className="text-xs text-red-400 mt-2">Rollback: {d.rollbackReason}</p>}
              {d.scheduledAt && <p className="text-xs text-purple-300 mt-2">Scheduled for {new Date(d.scheduledAt).toLocaleString()}</p>}
              <div className="mt-3 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${d.status === 'ROLLED_BACK' ? 'bg-red-500' : d.status === 'CANCELLED' ? 'bg-slate-500' : d.stagePercentage >= 100 ? 'bg-emerald-500' : 'bg-gradient-to-r from-brand-500 to-purple-500'}`}
                  style={{ width: `${d.stagePercentage}%` }}
                />
              </div>
              {d.stages && d.stages.length > 0 && (
                <div className="flex gap-1 mt-2">
                  {d.stages.map((s) => (
                    <span key={s.id} className={`h-1 flex-1 rounded-full ${s.status === 'IN_PROGRESS' ? 'bg-amber-400' : s.status === 'PASSED' ? 'bg-emerald-500' : s.status === 'FAILED' ? 'bg-red-500' : 'bg-white/10'}`} title={`${s.stagePercentage}% ${s.status}`} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}
