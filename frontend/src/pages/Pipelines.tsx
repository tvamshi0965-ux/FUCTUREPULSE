import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import type { PipelineRun } from '../types';

const STATUS_TONE: Record<string, any> = { QUEUED: 'slate', RUNNING: 'blue', SUCCESS: 'green', FAILURE: 'red', CANCELLED: 'amber' };

export default function Pipelines() {
  const { selected } = useProject();
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ provider: 'github', branch: '', commitSha: '', status: 'RUNNING', url: '' });

  const projectId = selected?.id;

  const load = useCallback(async () => {
    if (!projectId) { setLoading(false); return; }
    const r = await api.get(`/cicd/projects/${projectId}/pipeline-runs`);
    setRuns(r.data);
    setLoading(false);
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await api.post(`/cicd/projects/${projectId}/pipeline-runs`, {
      provider: form.provider, branch: form.branch || undefined, commitSha: form.commitSha || undefined,
      status: form.status, url: form.url || undefined,
    });
    setShowForm(false);
    load();
  };

  if (loading) return <Spinner />;
  if (!projectId) return <EmptyState title="Select a project" />;

  const counts = runs.reduce((a: any, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});

  return (
    <div>
      <PageHeader
        title="CI/CD Pipelines"
        subtitle="Pipeline runs recorded via API or GitHub webhooks (HMAC-verified)."
        actions={<button className="btn-primary" onClick={() => setShowForm(!showForm)}>+ Record run</button>}
      />

      <div className="flex gap-3 mb-5 flex-wrap">
        {['SUCCESS', 'FAILURE', 'RUNNING', 'QUEUED', 'CANCELLED'].map((s) => (
          <Badge key={s} tone={STATUS_TONE[s]}>{s}: {counts[s] ?? 0}</Badge>
        ))}
      </div>

      {showForm && (
        <GlassCard className="mb-6">
          <form onSubmit={create} className="grid sm:grid-cols-2 gap-4">
            <select className="input" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
              <option value="github">GitHub Actions</option>
              <option value="jenkins">Jenkins</option>
              <option value="gitlab">GitLab CI</option>
              <option value="generic">Generic</option>
            </select>
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {['QUEUED', 'RUNNING', 'SUCCESS', 'FAILURE', 'CANCELLED'].map((s) => <option key={s}>{s}</option>)}
            </select>
            <input className="input" placeholder="Branch" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
            <input className="input font-mono" placeholder="Commit SHA" value={form.commitSha} onChange={(e) => setForm({ ...form, commitSha: e.target.value })} />
            <input className="input sm:col-span-2" placeholder="Run URL (optional)" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            <div className="sm:col-span-2 flex gap-2">
              <button className="btn-primary">Record</button>
              <button type="button" className="btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      <GlassCard className="!p-0 overflow-hidden">
        {runs.length === 0 ? <EmptyState title="No pipeline runs" hint="Record runs manually or configure a GitHub webhook at /api/webhooks/cicd/:projectId" /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Provider</th><th>Branch</th><th>Commit</th><th>Status</th><th>Stage</th><th>Actor</th><th>Started</th></tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td><Badge tone="purple">{r.provider}</Badge></td>
                    <td className="font-mono text-xs">{r.branch ?? '—'}</td>
                    <td className="font-mono text-xs text-slate-500">{r.commitSha ? r.commitSha.slice(0, 8) : '—'}</td>
                    <td><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></td>
                    <td className="text-xs text-slate-400">{r.stage ?? '—'}</td>
                    <td className="text-xs text-slate-400">{r.actor ?? '—'}</td>
                    <td className="text-xs text-slate-500 whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <GlassCard className="mt-6">
        <h3 className="font-semibold text-white mb-2">GitHub Actions webhook setup</h3>
        <ol className="text-sm text-slate-400 space-y-1.5 list-decimal list-inside">
          <li>Repo → Settings → Webhooks → Add webhook</li>
          <li>Payload URL: <code className="font-mono text-xs text-emerald-300">{location.origin}/api/webhooks/cicd/{projectId}</code></li>
          <li>Content type: application/json · Secret: your <code className="font-mono text-xs">GITHUB_WEBHOOK_SECRET</code> or per-project integration secret</li>
          <li>Events: Workflow runs, Push</li>
        </ol>
        <p className="text-xs text-slate-500 mt-3">Sample workflow files are in <code className="font-mono">docs/ci-cd/</code>.</p>
      </GlassCard>
    </div>
  );
}
