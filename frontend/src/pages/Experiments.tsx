import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import type { Experiment } from '../types';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';

const STATUS_TONE: Record<string, any> = { DRAFT: 'slate', RUNNING: 'green', PAUSED: 'amber', COMPLETED: 'blue', CANCELLED: 'red' };

export default function Experiments() {
  const { selected } = useProject();
  const { user } = useAuth();
  const canWrite = ['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER', 'DEVELOPER'].includes(user?.role ?? '');
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedExp, setSelectedExp] = useState<Experiment | null>(null);
  const [results, setResults] = useState<any>(null);
  const [form, setForm] = useState({ name: '', description: '', hypothesis: '' });
  const [variants, setVariants] = useState([{ key: 'control', name: 'Control', weight: 50 }, { key: 'treatment', name: 'Treatment', weight: 50 }]);

  const projectId = selected?.id;

  const load = useCallback(async () => {
    if (!projectId) { setLoading(false); return; }
    const r = await api.get(`/projects/${projectId}/experiments`);
    setExperiments(r.data);
    setLoading(false);
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const openResults = async (exp: Experiment) => {
    setSelectedExp(exp);
    const r = await api.get(`/projects/${projectId}/experiments/${exp.id}/results`);
    setResults(r.data);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await api.post(`/projects/${projectId}/experiments`, {
      name: form.name, description: form.description || undefined, hypothesis: form.hypothesis || undefined,
      variants: variants.filter((v) => v.key && v.name),
    });
    setShowCreate(false); setForm({ name: '', description: '', hypothesis: '' });
    load();
  };

  const setStatus = async (id: string, status: string) => {
    await api.patch(`/projects/${projectId}/experiments/${id}`, { status });
    load();
    if (selectedExp?.id === id) openResults({ ...selectedExp, status: status as any });
  };

  if (loading) return <Spinner />;
  if (!projectId) return <EmptyState title="Select a project" />;

  return (
    <div>
      <PageHeader
        title="A/B Experiments"
        subtitle="Deterministic variant assignment with conversion tracking and significance estimates."
        actions={canWrite && <button className="btn-primary" onClick={() => setShowCreate(!showCreate)}>+ New experiment</button>}
      />

      {showCreate && (
        <GlassCard className="mb-6">
          <form onSubmit={create} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <input className="input" placeholder="Experiment name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input className="input" placeholder="Hypothesis (optional)" value={form.hypothesis} onChange={(e) => setForm({ ...form, hypothesis: e.target.value })} />
            </div>
            <input className="input" placeholder="Description (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Variants (weights are relative)</p>
              <div className="grid sm:grid-cols-2 gap-3">
                {variants.map((v, i) => (
                  <div key={i} className="flex gap-2">
                    <input className="input !w-28 font-mono" placeholder="key" value={v.key} onChange={(e) => { const n = [...variants]; n[i] = { ...v, key: e.target.value }; setVariants(n); }} />
                    <input className="input flex-1" placeholder="Name" value={v.name} onChange={(e) => { const n = [...variants]; n[i] = { ...v, name: e.target.value }; setVariants(n); }} />
                    <input className="input !w-20" type="number" min={1} value={v.weight} onChange={(e) => { const n = [...variants]; n[i] = { ...v, weight: Number(e.target.value) }; setVariants(n); }} />
                  </div>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button className="btn-primary">Create</button>
              <button type="button" className="btn-ghost" onClick={() => setShowCreate(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 space-y-3">
          {experiments.length === 0 ? <GlassCard><EmptyState title="No experiments" hint="Create one to start A/B testing." /></GlassCard> : experiments.map((exp) => (
            <GlassCard
              key={exp.id}
              className={`cursor-pointer transition hover:border-brand-500/40 ${selectedExp?.id === exp.id ? '!border-brand-500/60' : ''}`}
            >
              <div onClick={() => openResults(exp)}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-white">{exp.name}</h3>
                  <Badge tone={STATUS_TONE[exp.status]}>{exp.status}</Badge>
                </div>
                {exp.hypothesis && <p className="text-xs text-slate-500 mt-1 line-clamp-2">{exp.hypothesis}</p>}
                <div className="flex gap-3 mt-3 text-xs text-slate-400">
                  <span>{exp._count?.exposures ?? 0} exposures</span>
                  <span>{exp.variants.map((v) => `${v.key}:${v.weight}%`).join(' · ')}</span>
                </div>
                {canWrite && (
                  <div className="flex gap-2 mt-3" onClick={(e) => e.stopPropagation()}>
                    {exp.status === 'DRAFT' && <button className="btn-success !py-1 !px-3 !text-xs" onClick={() => setStatus(exp.id, 'RUNNING')}>Start</button>}
                    {exp.status === 'RUNNING' && <button className="btn-ghost !py-1 !px-3 !text-xs" onClick={() => setStatus(exp.id, 'PAUSED')}>Pause</button>}
                    {exp.status === 'PAUSED' && <button className="btn-success !py-1 !px-3 !text-xs" onClick={() => setStatus(exp.id, 'RUNNING')}>Resume</button>}
                    {!['COMPLETED', 'CANCELLED'].includes(exp.status) && <button className="btn-ghost !py-1 !px-3 !text-xs" onClick={() => setStatus(exp.id, 'COMPLETED')}>Complete</button>}
                  </div>
                )}
              </div>
            </GlassCard>
          ))}
        </div>

        <div className="lg:col-span-3">
          {!selectedExp ? (
            <GlassCard><EmptyState title="Select an experiment" hint="Results, conversion rates, and significance appear here." /></GlassCard>
          ) : !results ? <Spinner /> : (
            <div className="space-y-5">
              <GlassCard>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-white">{selectedExp.name}</h3>
                  <Badge tone={STATUS_TONE[selectedExp.status]}>{selectedExp.status}</Badge>
                </div>
                {selectedExp.hypothesis && <p className="text-sm text-slate-400 mb-4">{selectedExp.hypothesis}</p>}
                <div className="grid grid-cols-3 gap-3 mb-4">
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 text-center">
                    <p className="text-2xl font-bold text-white">{results.totalExposures}</p>
                    <p className="text-[11px] text-slate-500 uppercase">exposures</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 text-center">
                    <p className="text-2xl font-bold text-white">{results.variants.length}</p>
                    <p className="text-[11px] text-slate-500 uppercase">variants</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 text-center">
                    <p className={`text-2xl font-bold ${results.enoughData ? 'text-emerald-400' : 'text-amber-400'}`}>{results.enoughData ? 'Yes' : 'No'}</p>
                    <p className="text-[11px] text-slate-500 uppercase">enough data</p>
                  </div>
                </div>
                <p className="text-xs text-slate-500">{results.note}</p>
              </GlassCard>

              <GlassCard>
                <h3 className="font-semibold text-white mb-4">Conversion rate by variant</h3>
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={results.variants}>
                      <CartesianGrid stroke="#ffffff10" vertical={false} />
                      <XAxis dataKey="variant" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} />
                      <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #ffffff20', borderRadius: 12, fontSize: 12 }} formatter={(v: any) => `${(v * 100).toFixed(2)}%`} />
                      <Bar dataKey="conversionRate" name="Conversion" radius={[6, 6, 0, 0]}>
                        {results.variants.map((_: any, i: number) => <Cell key={i} fill={['#5b72f2', '#22c55e', '#f59e0b', '#8b5cf6'][i % 4]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </GlassCard>

              <GlassCard className="!p-0 overflow-hidden">
                <table className="table-base">
                  <thead><tr><th>Variant</th><th>Exposures</th><th>Conversions</th><th>Rate</th><th>Lift vs control</th><th>p-value</th><th>Significant?</th></tr></thead>
                  <tbody>
                    {results.variants.map((v: any) => {
                      const cmp = results.comparisons.find((c: any) => c.variant === v.variant);
                      return (
                        <tr key={v.variant}>
                          <td className="font-mono text-brand-300">{v.variant}</td>
                          <td>{v.exposures}</td>
                          <td>{v.conversions}</td>
                          <td className="font-mono">{(v.conversionRate * 100).toFixed(2)}%</td>
                          <td className="font-mono">{cmp?.lift != null ? `${(cmp.lift * 100).toFixed(1)}%` : '—'}</td>
                          <td className="font-mono">{cmp ? cmp.pValue.toFixed(3) : '—'}</td>
                          <td>{cmp ? (cmp.significant ? <Badge tone="green">yes</Badge> : <Badge tone="slate">no</Badge>) : 'control'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </GlassCard>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
