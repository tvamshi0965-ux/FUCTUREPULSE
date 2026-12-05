import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Spinner, EmptyState, Badge, EnvBadge } from '../components/ui';
import type { Deployment } from '../types';

const LEVEL_TONE: Record<string, any> = { LOW: 'green', MEDIUM: 'amber', HIGH: 'red', CRITICAL: 'red', UNKNOWN: 'slate' };

export default function RiskAnalysis() {
  const { selected } = useProject();
  const { user } = useAuth();
  const canRun = ['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER', 'DEVELOPER', 'RELEASE_MANAGER'].includes(user?.role ?? '');
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!selected) { setLoading(false); return; }
    const flags = await api.get(`/projects/${selected.id}/flags`);
    const deps = await Promise.all(
      flags.data.slice(0, 20).map((fl: any) =>
        api.get(`/projects/${selected.id}/flags/${fl.id}/deployments`).then((d) => d.data).catch(() => []),
      ),
    );
    setDeployments(deps.flat().slice(0, 30));
    setLoading(false);
  }, [selected]);

  useEffect(() => { load(); }, [load]);

  const runAnalysis = async (d: Deployment) => {
    setBusy(d.id);
    try {
      await api.post(`/projects/${selected!.id}/ai/deployment-risk/${d.id}`);
      setOpen(d.id);
      await load();
    } finally { setBusy(null); }
  };

  if (loading) return <Spinner />;
  if (!selected) return <EmptyState title="Select a project" />;

  const withReports = deployments.filter((d) => d.riskReport);
  const avgScore = withReports.length ? withReports.reduce((s, d) => s + (d.riskReport?.score ?? 0), 0) / withReports.length : null;

  return (
    <div>
      <PageHeader
        title="AI Risk Analysis"
        subtitle="Deterministic risk scoring over real deployment metrics — heuristic engine with optional LLM explanation."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <GlassCard className="!p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Analyzed</p><p className="text-2xl font-bold text-white mt-1">{withReports.length}</p></GlassCard>
        <GlassCard className="!p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Avg risk score</p><p className="text-2xl font-bold text-white mt-1">{avgScore !== null ? avgScore.toFixed(0) : '—'}</p></GlassCard>
        <GlassCard className="!p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">High/Critical</p><p className="text-2xl font-bold text-red-400 mt-1">{withReports.filter((d) => ['HIGH', 'CRITICAL'].includes(d.riskReport?.level ?? '')).length}</p></GlassCard>
        <GlassCard className="!p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Provider</p><p className="text-sm font-bold text-brand-300 mt-2">{withReports[0]?.riskReport?.provider ?? 'heuristic'}</p></GlassCard>
      </div>

      {deployments.length === 0 ? (
        <GlassCard><EmptyState title="No deployments" hint="Start a canary from a flag's detail page, then run risk analysis here." /></GlassCard>
      ) : (
        <div className="space-y-3">
          {deployments.map((d) => {
            const r = d.riskReport;
            const isOpen = open === d.id;
            return (
              <GlassCard key={d.id}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm text-brand-300">{(d as any).flag?.key ?? d.id.slice(0, 8)}</span>
                  <EnvBadge env={d.environment} />
                  <Badge tone={d.status === 'IN_PROGRESS' ? 'amber' : d.status === 'COMPLETED' ? 'green' : d.status === 'ROLLED_BACK' ? 'red' : 'slate'}>{d.status.replace('_', ' ')}</Badge>
                  <span className="font-mono text-sm">{d.stagePercentage}%</span>
                  <div className="flex-1" />
                  {r ? (
                    <Badge tone={LEVEL_TONE[r.level]}>{r.level} · {r.score}/100</Badge>
                  ) : (
                    <Badge tone="slate">not analyzed</Badge>
                  )}
                  {canRun && (
                    <button className="btn-primary !py-1.5 !px-3 !text-xs" disabled={busy === d.id} onClick={() => runAnalysis(d)}>
                      {busy === d.id ? 'Analyzing…' : r ? 'Re-analyze' : 'Analyze risk'}
                    </button>
                  )}
                  {r && <button className="btn-ghost !py-1.5 !px-3 !text-xs" onClick={() => setOpen(isOpen ? null : d.id)}>{isOpen ? 'Hide' : 'Details'}</button>}
                </div>

                {isOpen && r && (
                  <div className="mt-4 grid lg:grid-cols-2 gap-4">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Risk factors</h4>
                      <div className="space-y-1.5">
                        {r.factors.map((f) => (
                          <div key={f.factor} className="flex items-center gap-3 text-xs">
                            <span className="font-mono text-slate-400 w-44 truncate">{f.factor}</span>
                            <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                              <div className={`h-full rounded-full ${f.weight >= 15 ? 'bg-red-500' : f.weight >= 8 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, f.weight * 4)}%` }} />
                            </div>
                            <span className="font-mono text-slate-400 w-8 text-right">+{f.weight}</span>
                            <span className="text-slate-500 flex-1 truncate">{f.detail}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-3">
                      <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Recommendation</h4>
                        <p className="text-sm text-slate-300">Next stage: <b className="text-brand-300">{r.recommendation.suggestedStagePercentage}%</b> · observe <b>{r.recommendation.observationMinutes}min</b></p>
                        <ul className="mt-2 space-y-1">
                          {r.recommendation.mitigations.map((m, i) => <li key={i} className="text-xs text-slate-400 flex gap-2"><span className="text-brand-400">→</span>{m}</li>)}
                        </ul>
                      </div>
                      {r.explanation && (
                        <div className="rounded-xl bg-brand-600/10 border border-brand-500/20 p-4">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-brand-300 mb-2">Explanation <span className="normal-case text-slate-500">({r.provider})</span></h4>
                          <p className="text-sm text-slate-300 leading-relaxed">{r.explanation}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
