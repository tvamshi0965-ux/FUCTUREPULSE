import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import type { Project } from '../types';

interface ApiKey { id: string; name: string; prefix: string; scopes: string[]; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }

export default function ApiKeys() {
  const { user } = useAuth();
  const { projectId: pid } = useParams();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(pid ?? '');
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);
  const [name, setName] = useState('');
  const canWrite = user?.role !== 'VIEWER';

  useEffect(() => {
    api.get('/projects').then((r) => {
      setProjects(r.data);
      if (r.data.length) setProjectId((cur) => cur || r.data[0].id);
    });
  }, []);
  useEffect(() => { if (pid) setProjectId(pid); }, [pid]);

  const load = async (pid2: string) => {
    setLoading(true);
    const r = await api.get(`/projects/${pid2}/api-keys`);
    setKeys(r.data);
    setLoading(false);
  };
  useEffect(() => { if (projectId) load(projectId); }, [projectId, pid]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const r = await api.post(`/projects/${projectId}/api-keys`, { name, scopes: ['eval:read'] });
    setNewKey({ name: r.data.name, key: r.data.key });
    setName('');
    load(projectId);
  };

  const revoke = async (id: string) => {
    if (!confirm('Revoke this API key? Apps using it will lose access.')) return;
    await api.delete(`/projects/${projectId}/api-keys/${id}`);
    load(projectId);
  };

  return (
    <div>
      <PageHeader title="API Keys" subtitle="Keys authenticate your applications against the evaluation API." />

      <div className="flex items-center gap-3 mb-5">
        <span className="text-sm text-slate-400">Project:</span>
        <select className="input !w-64" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {canWrite && (
        <GlassCard className="mb-6">
          <form onSubmit={create} className="flex gap-3">
            <input className="input" placeholder="Key name (e.g. web-app-prod)" required value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn-primary shrink-0">Generate key</button>
          </form>
          {newKey && (
            <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
              <p className="text-sm font-semibold text-emerald-300 mb-1">Copy this key now — it won't be shown again.</p>
              <code className="font-mono text-sm text-emerald-200 break-all">{newKey.key}</code>
              <button className="btn-ghost !py-1 !px-3 !text-xs ml-3" onClick={() => navigator.clipboard.writeText(newKey.key)}>Copy</button>
            </div>
          )}
        </GlassCard>
      )}

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : keys.length === 0 ? (
          <EmptyState title="No API keys" hint="Generate one to let your apps evaluate flags." />
        ) : (
          <table className="table-base">
            <thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Last used</th><th>Status</th>{canWrite && <th />}</tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="font-medium text-white">{k.name}</td>
                  <td className="font-mono text-xs text-slate-400">{k.prefix}…</td>
                  <td>{k.scopes.map((s) => <Badge key={s} tone="blue">{s}</Badge>)}</td>
                  <td className="text-xs text-slate-500">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'never'}</td>
                  <td>{k.revokedAt ? <Badge tone="red">revoked</Badge> : <Badge tone="green">active</Badge>}</td>
                  {canWrite && <td>{!k.revokedAt && <button onClick={() => revoke(k.id)} className="text-xs text-red-400 hover:text-red-300">Revoke</button>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>

      <GlassCard className="mt-6">
        <h3 className="font-semibold text-white mb-2">Usage</h3>
        <pre className="font-mono text-xs bg-black/40 rounded-xl p-4 overflow-x-auto text-emerald-300">{`# Single flag
curl "${location.origin}/api/v1/eval/flags/my-flag?environment=PRODUCTION&userId=u_123" \\
  -H "X-API-Key: fp_..."

# Batch bootstrap (all flags for a user)
curl -X POST "${location.origin}/api/v1/eval/batch" \\
  -H "X-API-Key: fp_..." -H "Content-Type: application/json" \\
  -d '{"environment":"PRODUCTION","userId":"u_123","attributes":{"country":"US","plan":"pro"}}'`}</pre>
      </GlassCard>
    </div>
  );
}
