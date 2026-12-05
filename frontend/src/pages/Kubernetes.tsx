import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import type { K8sCluster } from '../types';

export default function Kubernetes() {
  const [clusters, setClusters] = useState<K8sCluster[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<K8sCluster | null>(null);
  const [tab, setTab] = useState<'deployments' | 'pods' | 'events'>('deployments');
  const [detail, setDetail] = useState<any>(null);
  const [form, setForm] = useState({ name: '', server: '', namespace: 'default', token: '', caCert: '', skipTlsVerify: false });

  const load = useCallback(async () => {
    const r = await api.get('/kubernetes');
    setClusters(r.data);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/kubernetes', {
      name: form.name, server: form.server, namespace: form.namespace,
      token: form.token || undefined, caCert: form.caCert || undefined, skipTlsVerify: form.skipTlsVerify,
    });
    setShowForm(false);
    setForm({ name: '', server: '', namespace: 'default', token: '', caCert: '', skipTlsVerify: false });
    load();
  };

  const checkHealth = async (c: K8sCluster) => {
    await api.get(`/kubernetes/${c.id}/health`);
    load();
  };

  const remove = async (id: string) => {
    if (!confirm('Remove this cluster registration?')) return;
    await api.delete(`/kubernetes/${id}`);
    if (selected?.id === id) setSelected(null);
    load();
  };

  const loadDetail = async (c: K8sCluster, t: string) => {
    setSelected(c); setTab(t as any); setDetail(null);
    try {
      if (t === 'deployments') setDetail(await api.get(`/kubernetes/${c.id}/deployments`).then((r) => r.data));
      if (t === 'pods') setDetail(await api.get(`/kubernetes/${c.id}/pods`).then((r) => r.data));
      if (t === 'events') setDetail(await api.get(`/kubernetes/${c.id}/events`).then((r) => r.data));
    } catch (err: any) {
      setDetail({ error: err.response?.data?.error ?? 'Cluster unreachable' });
    }
  };

  const statusTone = (s: string) => s === 'HEALTHY' ? 'green' : s === 'UNREACHABLE' ? 'red' : 'slate';

  return (
    <div>
      <PageHeader
        title="Kubernetes"
        subtitle="Register clusters with least-privilege service-account tokens (encrypted at rest). Tokens are never returned by the API."
        actions={<button className="btn-primary" onClick={() => setShowForm(!showForm)}>+ Register cluster</button>}
      />

      {showForm && (
        <GlassCard className="mb-6">
          <form onSubmit={create} className="grid sm:grid-cols-2 gap-4">
            <input className="input" placeholder="Cluster name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="input" placeholder="API server URL (https://...)" required value={form.server} onChange={(e) => setForm({ ...form, server: e.target.value })} />
            <input className="input" placeholder="Namespace" value={form.namespace} onChange={(e) => setForm({ ...form, namespace: e.target.value })} />
            <input className="input font-mono" type="password" placeholder="Service-account token (optional, encrypted)" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
            <textarea className="input font-mono sm:col-span-2" rows={2} placeholder="CA cert PEM (optional)" value={form.caCert} onChange={(e) => setForm({ ...form, caCert: e.target.value })} />
            <label className="flex items-center gap-2 text-sm text-slate-400 sm:col-span-2">
              <input type="checkbox" className="accent-brand-500" checked={form.skipTlsVerify} onChange={(e) => setForm({ ...form, skipTlsVerify: e.target.checked })} />
              Skip TLS verification (dev only)
            </label>
            <div className="sm:col-span-2 flex gap-2">
              <button className="btn-primary">Register</button>
              <button type="button" className="btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 space-y-3">
          {loading ? <Spinner /> : clusters.length === 0 ? (
            <GlassCard><EmptyState title="No clusters" hint="Register a Kubernetes cluster to monitor workloads." /></GlassCard>
          ) : clusters.map((c) => (
            <GlassCard key={c.id} className={`cursor-pointer transition hover:border-brand-500/40 ${selected?.id === c.id ? '!border-brand-500/60' : ''}`}>
              <div onClick={() => loadDetail(c, 'deployments')}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-white">{c.name}</h3>
                  <Badge tone={statusTone(c.status) as any}>{c.status.toLowerCase()}</Badge>
                </div>
                <p className="text-xs font-mono text-slate-500 mt-1 truncate">{c.server}</p>
                <p className="text-xs text-slate-500">ns: {c.namespace} · seen {c.lastSeenAt ? new Date(c.lastSeenAt).toLocaleString() : 'never'}</p>
                {c.lastError && <p className="text-xs text-red-400 mt-1 truncate">{c.lastError}</p>}
                <div className="flex gap-2 mt-3" onClick={(e) => e.stopPropagation()}>
                  <button className="btn-ghost !py-1 !px-3 !text-xs" onClick={() => checkHealth(c)}>Check health</button>
                  <button className="btn-danger !py-1 !px-3 !text-xs" onClick={() => remove(c.id)}>Remove</button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>

        <div className="lg:col-span-3">
          {!selected ? (
            <GlassCard><EmptyState title="Select a cluster" hint="Deployments, pods, and events appear here." /></GlassCard>
          ) : (
            <GlassCard>
              <div className="flex gap-2 mb-4">
                {(['deployments', 'pods', 'events'] as const).map((t) => (
                  <button key={t} onClick={() => loadDetail(selected, t)} className={`badge cursor-pointer capitalize ${tab === t ? 'bg-brand-600/30 text-brand-200 border border-brand-500/50' : 'bg-white/5 text-slate-400 border border-white/10'}`}>{t}</button>
                ))}
              </div>
              {!detail ? <Spinner /> : detail.error ? (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 text-sm text-red-300">{detail.error}</div>
              ) : tab === 'deployments' ? (
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead><tr><th>Deployment</th><th>Replicas</th><th>Ready</th><th>Available</th><th>Updated</th></tr></thead>
                    <tbody>
                      {(detail.deployments ?? []).map((d: any) => (
                        <tr key={d.name}>
                          <td className="font-mono text-brand-300">{d.name}</td>
                          <td>{d.replicas}</td>
                          <td>{d.readyReplicas}</td>
                          <td>{d.availableReplicas}</td>
                          <td>{d.updatedReplicas}</td>
                        </tr>
                      ))}
                      {(detail.deployments ?? []).length === 0 && <tr><td colSpan={5}><EmptyState title="No deployments" /></td></tr>}
                    </tbody>
                  </table>
                </div>
              ) : tab === 'pods' ? (
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead><tr><th>Pod</th><th>Phase</th><th>Node</th><th>Restarts</th><th>Ready</th></tr></thead>
                    <tbody>
                      {(detail.pods ?? []).map((p: any) => (
                        <tr key={p.name}>
                          <td className="font-mono text-xs">{p.name}</td>
                          <td><Badge tone={p.phase === 'Running' ? 'green' : p.phase === 'Pending' ? 'amber' : 'red'}>{p.phase}</Badge></td>
                          <td className="text-xs text-slate-400">{p.node ?? '—'}</td>
                          <td>{p.restarts}</td>
                          <td>{p.ready ? <Badge tone="green">yes</Badge> : <Badge tone="red">no</Badge>}</td>
                        </tr>
                      ))}
                      {(detail.pods ?? []).length === 0 && <tr><td colSpan={5}><EmptyState title="No pods" /></td></tr>}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {(detail.events ?? []).map((e: any, i: number) => (
                    <div key={i} className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-4 py-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <Badge tone={e.type === 'Warning' ? 'red' : 'green'}>{e.type}</Badge>
                        <span className="font-semibold text-slate-300">{e.reason}</span>
                        <span className="text-slate-500">{e.object} ×{e.count}</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{e.message}</p>
                    </div>
                  ))}
                  {(detail.events ?? []).length === 0 && <EmptyState title="No events" />}
                </div>
              )}
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}
