import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

export default function AdminOrgs() {
  const [orgs, setOrgs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [detail, setDetail] = useState<any>(null);

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/organizations', { params: { q } });
    setOrgs(r.data); setLoading(false);
  }, [q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/v1/admin/organizations', { name });
    setShowCreate(false); setName(''); load();
  };

  const setStatus = async (id: string, status: string) => {
    if (!confirm(`${status === 'SUSPENDED' ? 'Suspend' : 'Activate'} this organization and all its users?`)) return;
    await api.post(`/v1/admin/organizations/${id}/${status === 'SUSPENDED' ? 'suspend' : 'activate'}`);
    load();
  };

  const openDetail = async (id: string) => {
    const r = await api.get(`/v1/admin/organizations/${id}`);
    setDetail(r.data);
  };

  return (
    <div>
      <PageHeader title="Organizations" subtitle="All tenants — members, projects, flags, deployments, usage." actions={<button className="btn-primary" onClick={() => setShowCreate(!showCreate)}>+ New org</button>} />

      {showCreate && (
        <GlassCard className="mb-5">
          <form onSubmit={create} className="flex gap-3">
            <input className="input flex-1" placeholder="Organization name" required value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn-primary">Create</button>
          </form>
        </GlassCard>
      )}

      <input className="input !w-72 mb-5" placeholder="Search organizations…" value={q} onChange={(e) => setQ(e.target.value)} />

      <div className="grid lg:grid-cols-3 gap-6">
        <GlassCard className="!p-0 overflow-hidden lg:col-span-2">
          {loading ? <Spinner /> : orgs.length === 0 ? <EmptyState title="No organizations" /> : (
            <table className="table-base">
              <thead><tr><th>Organization</th><th>Owner</th><th>Members</th><th>Projects</th><th>Flags</th><th>Deployments</th><th>Status</th><th /></tr></thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => openDetail(o.id)}>
                    <td className="font-medium text-white">{o.name}</td>
                    <td className="text-xs text-slate-400">{o.owner?.email ?? '—'}</td>
                    <td>{o.memberCount}</td>
                    <td>{o.projectCount}</td>
                    <td>{o.flagCount}</td>
                    <td>{o.deploymentCount}</td>
                    <td><Badge tone={o.status === 'ACTIVE' ? 'green' : 'red'}>{o.status}</Badge></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {o.status === 'ACTIVE'
                        ? <button className="text-xs text-red-400 hover:underline" onClick={() => setStatus(o.id, 'SUSPENDED')}>suspend</button>
                        : <button className="text-xs text-emerald-400 hover:underline" onClick={() => setStatus(o.id, 'ACTIVE')}>activate</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>

        <div>
          {!detail ? <GlassCard><EmptyState title="Select an organization" hint="Members, projects, and usage stats appear here." /></GlassCard> : (
            <GlassCard>
              <h3 className="font-semibold text-white">{detail.name}</h3>
              <p className="text-xs text-slate-500 font-mono mb-4">{detail.id}</p>
              <div className="grid grid-cols-3 gap-2 mb-4 text-center">
                {[['Users', detail.users.length], ['Projects', detail.projects.length], ['Flags', detail.stats.flags], ['Deploys', detail.stats.deployments], ['Evals 24h', detail.stats.evals24h]].map(([l, v]) => (
                  <div key={l as string} className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-2">
                    <p className="text-lg font-bold text-white">{v}</p>
                    <p className="text-[10px] text-slate-500 uppercase">{l}</p>
                  </div>
                ))}
              </div>
              <h4 className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Members</h4>
              <div className="space-y-1 max-h-40 overflow-y-auto mb-4">
                {detail.users.map((u: any) => (
                  <div key={u.id} className="flex justify-between text-xs">
                    <span className="text-slate-300">{u.name} <span className="text-slate-600">({u.role})</span></span>
                    <Badge tone={u.status === 'ACTIVE' ? 'green' : 'red'}>{u.status}</Badge>
                  </div>
                ))}
              </div>
              <h4 className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Projects</h4>
              <div className="space-y-1">
                {detail.projects.map((p: any) => (
                  <div key={p.id} className="flex justify-between text-xs">
                    <span className="text-slate-300">{p.name}</span>
                    <Badge tone={p.status === 'ACTIVE' ? 'green' : 'slate'}>{p.status}</Badge>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}
