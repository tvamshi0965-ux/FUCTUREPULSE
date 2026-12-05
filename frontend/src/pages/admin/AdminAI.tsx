import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

const LEVEL_TONE: Record<string, any> = { LOW: 'green', MEDIUM: 'amber', HIGH: 'red', CRITICAL: 'red' };

export default function AdminAI() {
  const [stats, setStats] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);

  useEffect(() => {
    Promise.all([api.get('/v1/admin/ai/stats'), api.get('/v1/admin/ai/config')]).then(([s, c]) => {
      setStats(s.data); setConfig(c.data);
    });
  }, []);

  if (!stats) return <Spinner />;

  return (
    <div>
      <PageHeader title="AI Intelligence" subtitle="Deployment risk reports, model configuration, and analysis history." />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <GlassCard className="!p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">Risk reports</p><p className="text-2xl font-bold text-white mt-1">{stats.totalReports}</p></GlassCard>
        {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((l) => (
          <GlassCard key={l} className="!p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">{l}</p><p className={`text-2xl font-bold mt-1 ${LEVEL_TONE[l] === 'green' ? 'text-emerald-400' : LEVEL_TONE[l] === 'amber' ? 'text-amber-400' : 'text-red-400'}`}>{stats.byLevel?.[l] ?? 0}</p></GlassCard>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <GlassCard>
          <h3 className="font-semibold text-white mb-3">Provider configuration</h3>
          <div className="space-y-2 text-sm">
            <p className="flex justify-between"><span className="text-slate-400">Provider</span><Badge tone="purple">{config?.provider}</Badge></p>
            <p className="flex justify-between"><span className="text-slate-400">Model</span><span className="font-mono text-xs">{config?.model}</span></p>
            <p className="flex justify-between"><span className="text-slate-400">Rate limit</span><span>{config?.maxRequestsPerMin}/min</span></p>
            <p className="flex justify-between"><span className="text-slate-400">API key</span><Badge tone={config?.hasApiKey ? 'green' : 'slate'}>{config?.hasApiKey ? 'configured' : 'not set (heuristic)'}</Badge></p>
          </div>
          <p className="text-xs text-slate-600 mt-4">{config?.note}</p>
          <p className="text-xs text-slate-500 mt-2">Configure via Platform Settings → AI category. Keys are write-only.</p>
        </GlassCard>

        <GlassCard className="lg:col-span-2 !p-0 overflow-hidden">
          <div className="px-6 py-4 border-b border-white/5"><h3 className="font-semibold text-white">Recent risk reports</h3></div>
          {stats.recent.length === 0 ? <EmptyState title="No risk reports yet" hint="Run AI risk analysis from a flag's deployment panel." /> : (
            <table className="table-base">
              <thead><tr><th>Flag</th><th>Env</th><th>Stage</th><th>Score</th><th>Level</th><th>When</th></tr></thead>
              <tbody>
                {stats.recent.map((r: any) => (
                  <tr key={r.id}>
                    <td className="font-mono text-brand-300">{r.deployment?.flag?.key}</td>
                    <td><Badge tone="blue">{r.deployment?.environment}</Badge></td>
                    <td className="font-mono">{r.deployment?.stagePercentage}%</td>
                    <td className="font-mono">{r.score}</td>
                    <td><Badge tone={LEVEL_TONE[r.level]}>{r.level}</Badge></td>
                    <td className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
