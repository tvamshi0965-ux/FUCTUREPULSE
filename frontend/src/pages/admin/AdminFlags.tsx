import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

export default function AdminFlags() {
  const [flags, setFlags] = useState<any[]>([]);
  const [unused, setUnused] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [showKill, setShowKill] = useState(false);
  const [killForm, setKillForm] = useState({ scope: 'flag', id: '', environment: '', action: 'engage', reason: '' });

  const load = useCallback(async () => {
    const [f, u] = await Promise.all([
      api.get('/v1/admin/flags', { params: { q } }),
      api.get('/v1/admin/flags/unused'),
    ]);
    setFlags(f.data); setUnused(u.data); setLoading(false);
  }, [q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const disable = async (id: string) => {
    if (!confirm('Disable this flag in ALL environments immediately?')) return;
    await api.post(`/v1/admin/flags/${id}/disable`);
    load();
  };

  const killSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/v1/admin/kill-switch', {
      scope: killForm.scope,
      id: killForm.id,
      environment: killForm.environment || undefined,
      action: killForm.action,
      reason: killForm.reason || undefined,
    });
    setShowKill(false);
    load();
  };

  const activeEnvs = (f: any) => f.environments.filter((e: any) => e.enabled).map((e: any) => e.environment);

  return (
    <div>
      <PageHeader
        title="Global Feature Flag Control"
        subtitle="All flags across the platform — emergency disable and multi-scope kill switches."
        actions={<button className="btn-danger" onClick={() => setShowKill(!showKill)}>⚠ Kill switch</button>}
      />

      {showKill && (
        <GlassCard className="mb-5 !border-red-500/40">
          <form onSubmit={killSwitch} className="grid sm:grid-cols-3 gap-3">
            <select className="input" value={killForm.scope} onChange={(e) => setKillForm({ ...killForm, scope: e.target.value })}>
              <option value="flag">Single flag</option>
              <option value="project">Whole project</option>
              <option value="environment">Environment (all flags)</option>
              <option value="organization">Whole organization</option>
            </select>
            <input className="input font-mono" placeholder={killForm.scope === 'environment' ? 'PRODUCTION' : 'ID (flag/project/org)'} required value={killForm.id} onChange={(e) => setKillForm({ ...killForm, id: e.target.value })} />
            <select className="input" value={killForm.environment} onChange={(e) => setKillForm({ ...killForm, environment: e.target.value })}>
              <option value="">All environments</option>
              {['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => <option key={e}>{e}</option>)}
            </select>
            <select className="input" value={killForm.action} onChange={(e) => setKillForm({ ...killForm, action: e.target.value })}>
              <option value="engage">Engage (disable)</option>
              <option value="release">Release (re-enable configs)</option>
            </select>
            <input className="input sm:col-span-2" placeholder="Reason (logged to audit)" value={killForm.reason} onChange={(e) => setKillForm({ ...killForm, reason: e.target.value })} />
            <button className="btn-danger">Execute</button>
          </form>
        </GlassCard>
      )}

      <input className="input !w-72 mb-5" placeholder="Search flags…" value={q} onChange={(e) => setQ(e.target.value)} />

      <GlassCard className="!p-0 overflow-hidden mb-6">
        {loading ? <Spinner /> : flags.length === 0 ? <EmptyState title="No flags" /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Flag</th><th>Project</th><th>Type</th><th>Enabled in</th><th>Exposures</th><th>Owner</th><th /></tr></thead>
              <tbody>
                {flags.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <p className="font-mono text-brand-300">{f.key}</p>
                      <p className="text-xs text-slate-500">{f.name}</p>
                    </td>
                    <td className="text-xs">{f.project?.name}</td>
                    <td><Badge tone="purple">{f.type}</Badge></td>
                    <td className="text-xs">{activeEnvs(f).length ? activeEnvs(f).join(', ') : <span className="text-slate-600">none</span>}</td>
                    <td>{f._count?.exposures ?? 0}</td>
                    <td className="text-xs text-slate-400">{f.owner?.email ?? '—'}</td>
                    <td><button className="text-xs text-red-400 hover:underline" onClick={() => disable(f.id)}>disable all</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {unused.length > 0 && (
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Unused flags ({unused.length})</h3>
          <p className="text-xs text-slate-500 mb-3">Enabled nowhere with zero exposures — candidates for cleanup.</p>
          <div className="flex flex-wrap gap-2">
            {unused.slice(0, 30).map((f) => (
              <Badge key={f.id} tone="slate"><span className="font-mono">{f.key}</span> · {f.project}</Badge>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
