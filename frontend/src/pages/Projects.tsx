import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Badge, EmptyState, Spinner } from '../components/ui';

export default function Projects() {
  const { projects, selected, setSelectedId, refresh } = useProject();
  const { user } = useAuth();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canWrite = user?.role !== 'VIEWER';

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api.post('/projects', form);
      await refresh();
      setSelectedId(r.data.id);
      setShowCreate(false);
      setForm({ name: '', description: '' });
    } catch (err: any) {
      setError(err.response?.data?.error ?? 'Failed to create project');
    } finally { setBusy(false); }
  };

  const remove = async (id: string, name: string) => {
    if (!confirm(`Delete project "${name}" and all its flags? This cannot be undone.`)) return;
    await api.delete(`/projects/${id}`);
    await refresh();
  };

  return (
    <div>
      <PageHeader
        title="Projects"
        subtitle="Each project owns its flags, targeting rules, deployments, and API keys."
        actions={canWrite && <button className="btn-primary" onClick={() => setShowCreate(!showCreate)}>+ New project</button>}
      />

      {showCreate && (
        <GlassCard className="mb-6">
          <form onSubmit={create} className="grid sm:grid-cols-2 gap-4">
            <input className="input" placeholder="Project name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="input" placeholder="Description (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            {error && <p className="text-sm text-red-400 sm:col-span-2">{error}</p>}
            <div className="sm:col-span-2 flex gap-2">
              <button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
              <button type="button" className="btn-ghost" onClick={() => setShowCreate(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      {projects.length === 0 ? (
        <GlassCard><EmptyState title="No projects yet" hint="Create a project to start managing feature flags." /></GlassCard>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {projects.map((p) => (
            <GlassCard
              key={p.id}
              className={`cursor-pointer transition-all hover:border-brand-500/40 ${selected?.id === p.id ? '!border-brand-500/60 bg-brand-600/5' : ''}`}
            >
              <div onClick={() => setSelectedId(p.id)}>
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-white">{p.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">{p.id.slice(0, 8)}…</p>
                  </div>
                  {selected?.id === p.id && <Badge tone="blue">active</Badge>}
                </div>
                {p.description && <p className="text-sm text-slate-400 mt-2 line-clamp-2">{p.description}</p>}
                <div className="flex gap-4 mt-4 text-xs text-slate-400">
                  <span>🚩 {p._count?.flags ?? 0} flags</span>
                  <span>🔑 {p._count?.apiKeys ?? 0} keys</span>
                </div>
                <div className="flex gap-2 mt-4">
                  <Link to={`/projects/${p.id}/flags`} className="btn-ghost !py-1.5 !px-3 !text-xs flex-1">Flags</Link>
                  <Link to={`/projects/${p.id}/analytics`} className="btn-ghost !py-1.5 !px-3 !text-xs flex-1">Analytics</Link>
                  {user?.role === 'ADMIN' && (
                    <button onClick={(e) => { e.stopPropagation(); remove(p.id, p.name); }} className="btn-danger !py-1.5 !px-3 !text-xs">Delete</button>
                  )}
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
