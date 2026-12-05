import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

const STATUS_TONE: Record<string, any> = { QUEUED: 'slate', RUNNING: 'blue', SUCCESS: 'green', FAILURE: 'red', CANCELLED: 'amber' };

export default function AdminCICD() {
  const [runs, setRuns] = useState<any[]>([]);
  const [integrations, setIntegrations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const [r, i] = await Promise.all([api.get('/v1/admin/pipeline-runs'), api.get('/v1/admin/integrations')]);
    setRuns(r.data); setIntegrations(i.data); setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const disable = async (id: string) => {
    if (!confirm('Disable this integration? It will stop receiving webhooks/events.')) return;
    await api.post(`/v1/admin/integrations/${id}/disable`);
    load();
  };

  return (
    <div>
      <PageHeader title="CI/CD Administration" subtitle="Pipeline runs and integrations across all projects." />

      <GlassCard className="mb-6">
        <h3 className="font-semibold text-white mb-3">Integrations</h3>
        {integrations.length === 0 ? <EmptyState title="No integrations" hint="GitHub/Jenkins/Slack/webhook integrations are configured per project." /> : (
          <div className="flex flex-wrap gap-2">
            {integrations.map((i) => (
              <div key={i.id} className="flex items-center gap-2 rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2">
                <Badge tone="purple">{i.type}</Badge>
                <span className="text-sm text-slate-300">{i.name}</span>
                <span className="text-xs text-slate-500">{i.org?.name ?? i.project?.name}</span>
                <Badge tone={i.enabled ? 'green' : 'red'}>{i.enabled ? 'enabled' : 'disabled'}</Badge>
                {i.enabled && <button className="text-xs text-red-400 hover:underline" onClick={() => disable(i.id)}>disable</button>}
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : runs.length === 0 ? <EmptyState title="No pipeline runs" /> : (
          <table className="table-base">
            <thead><tr><th>Provider</th><th>Project / Org</th><th>Branch</th><th>Commit</th><th>Status</th><th>Stage</th><th>Actor</th><th>When</th></tr></thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td><Badge tone="purple">{r.provider}</Badge></td>
                  <td className="text-xs text-slate-400">{r.project?.name} · {r.project?.org?.name}</td>
                  <td className="font-mono text-xs">{r.branch ?? '—'}</td>
                  <td className="font-mono text-xs text-slate-500">{r.commitSha ? r.commitSha.slice(0, 8) : '—'}</td>
                  <td><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></td>
                  <td className="text-xs">{r.stage ?? '—'}</td>
                  <td className="text-xs text-slate-400">{r.actor ?? '—'}</td>
                  <td className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>
    </div>
  );
}
