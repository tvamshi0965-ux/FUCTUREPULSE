import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

export default function AdminProjects() {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<any>(null);

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/projects', { params: { q } });
    setProjects(r.data); setLoading(false);
  }, [q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const setStatus = async (id: string, status: string) => {
    if (status === 'ARCHIVED' && !confirm('Archive this project? Its flags and history are preserved but hidden.')) return;
    await api.patch(`/v1/admin/projects/${id}`, { status });
    load(); if (detail?.id === id) openDetail(id);
  };

  const openDetail = async (id: string) => {
    const r = await api.get(`/v1/admin/projects/${id}`);
    setDetail(r.data);
  };

  const statusTone = (s: string) => s === 'ACTIVE' ? 'green' : s === 'SUSPENDED' ? 'amber' : 'slate';

  return (
    <div>
      <PageHeader title="Project Management" subtitle="Every project across all organizations." />
      <input className="input !w-72 mb-5" placeholder="Search projects…" value={q} onChange={(e) => setQ(e.target.value)} />

      <div className="grid lg:grid-cols-3 gap-6">
        <GlassCard className="!p-0 overflow-hidden lg:col-span-2">
          {loading ? <Spinner /> : projects.length === 0 ? <EmptyState title="No projects" /> : (
            <table className="table-base">
              <thead><tr><th>Project</th><th>Organization</th><th>Flags</th><th>Deployments</th><th>Active</th><th>Status</th></tr></thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} className={`cursor-pointer ${detail?.id === p.id ? 'bg-brand-600/10' : ''}`} onClick={() => openDetail(p.id)}>
                    <td>
                      <p className="font-medium text-white">{p.name}</p>
                      <p className="text-xs text-slate-500">{p.description ?? ''}</p>
                    </td>
                    <td className="text-xs text-slate-400">{p.org?.name}</td>
                    <td>{p._count?.flags ?? 0}</td>
                    <td>{p.deploymentCount}</td>
                    <td>{p.activeDeployments}</td>
                    <td><Badge tone={statusTone(p.status) as any}>{p.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>

        <div>
          {!detail ? <GlassCard><EmptyState title="Select a project" hint="Flags, deployments, and API keys appear here." /></GlassCard> : (
            <GlassCard>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-white">{detail.name}</h3>
                  <p className="text-xs text-slate-500">{detail.org?.name} · created {new Date(detail.createdAt).toLocaleDateString()}</p>
                </div>
                <select className="input !w-auto !py-1 !px-2 !text-xs" value={detail.status} onChange={(e) => setStatus(detail.id, e.target.value)}>
                  {['ACTIVE', 'SUSPENDED', 'ARCHIVED'].map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              {detail.description && <p className="text-sm text-slate-400 mb-4">{detail.description}</p>}
              <h4 className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Feature flags ({detail.flags?.length ?? 0})</h4>
              <div className="space-y-1 max-h-40 overflow-y-auto mb-4">
                {(detail.flags ?? []).map((f: any) => (
                  <div key={f.id} className="flex justify-between text-xs">
                    <span className="font-mono text-brand-300">{f.key}</span>
                    <span className="text-slate-500">{f.type}</span>
                  </div>
                ))}
              </div>
              <h4 className="text-[11px] font-semibold uppercase text-slate-500 mb-2">API keys</h4>
              <div className="space-y-1">
                {(detail.apiKeys ?? []).map((k: any) => (
                  <div key={k.id} className="flex justify-between text-xs">
                    <span className="text-slate-300">{k.name} <span className="font-mono text-slate-600">{k.prefix}…</span></span>
                    <Badge tone={k.revokedAt ? 'red' : 'green'}>{k.revokedAt ? 'revoked' : 'active'}</Badge>
                  </div>
                ))}
                {(detail.apiKeys ?? []).length === 0 && <p className="text-xs text-slate-600">None</p>}
              </div>
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}
