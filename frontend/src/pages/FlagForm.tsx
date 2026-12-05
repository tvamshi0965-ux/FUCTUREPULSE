import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { PageHeader, GlassCard } from '../components/ui';
import type { Environment, FlagType, FlagVariant } from '../types';

const ENVS: Environment[] = ['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'];
const TYPES: FlagType[] = ['BOOLEAN', 'STRING', 'NUMBER', 'JSON'];

export default function FlagForm() {
  const { projectId, flagId } = useParams();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ key: '', name: '', description: '', type: 'BOOLEAN' as FlagType, defaultValue: '', expiryDate: '' });
  const [variants, setVariants] = useState<FlagVariant[]>([]);
  const [envs, setEnvs] = useState<Record<Environment, { enabled: boolean; rolloutPercentage: number }>>(
    Object.fromEntries(ENVS.map((e) => [e, { enabled: e === 'DEVELOPMENT', rolloutPercentage: e === 'PRODUCTION' ? 0 : 100 }])) as any,
  );

  useEffect(() => {
    if (!flagId) return;
    api.get(`/projects/${projectId}/flags/${flagId}`).then((r) => {
      const d = r.data;
      setForm({
        key: d.key, name: d.name, description: d.description ?? '',
        type: d.type ?? 'BOOLEAN',
        defaultValue: d.defaultValue !== undefined && d.defaultValue !== null ? JSON.stringify(d.defaultValue) : '',
        expiryDate: d.expiryDate ? d.expiryDate.slice(0, 10) : '',
      });
      setVariants((d.variants ?? []).map((v: any) => ({ key: v.key, name: v.name, weight: v.weight, payload: v.payload })));
    });
  }, [flagId, projectId]);

  const parseDefault = (): unknown => {
    if (!form.defaultValue.trim()) return undefined;
    try { return JSON.parse(form.defaultValue); } catch { return form.defaultValue; }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (flagId) {
        await api.patch(`/projects/${projectId}/flags/${flagId}`, {
          name: form.name.trim(),
          description: form.description || null,
          defaultValue: parseDefault() ?? null,
          expiryDate: form.expiryDate ? new Date(form.expiryDate).toISOString() : null,
          variants: variants.filter((v) => v.key && v.name),
        });
        navigate(`/projects/${projectId}/flags/${flagId}`);
      } else {
        const r = await api.post(`/projects/${projectId}/flags`, {
          key: form.key.trim(),
          name: form.name.trim(),
          description: form.description || undefined,
          type: form.type,
          defaultValue: parseDefault(),
          expiryDate: form.expiryDate ? new Date(form.expiryDate).toISOString() : undefined,
          variants: variants.filter((v) => v.key && v.name),
          environments: ENVS.map((env) => ({ environment: env, ...envs[env] })),
        });
        navigate(`/projects/${projectId}/flags/${r.data.id}`);
      }
    } catch (err: any) {
      setError(err.response?.data?.error ?? 'Failed to save flag');
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title={flagId ? 'Edit Feature Flag' : 'Create Feature Flag'} subtitle={flagId ? 'Update flag configuration.' : 'Define a flag, its type, variants, and initial state per environment.'} />
      <form onSubmit={submit} className="space-y-5">
        <GlassCard className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Flag key</label>
            <input
              className="input mt-1.5 font-mono"
              required
              disabled={!!flagId}
              placeholder="new-checkout-flow"
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })}
            />
            <p className="text-[11px] text-slate-500 mt-1">Unique within the project. Used by SDKs: <code className="font-mono">eval/flags/&lt;key&gt;</code></p>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Display name</label>
            <input className="input mt-1.5" required placeholder="New checkout flow" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Description</label>
            <textarea className="input mt-1.5" rows={3} placeholder="What does this flag control?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Type</label>
              <select className="input mt-1.5" value={form.type} disabled={!!flagId} onChange={(e) => setForm({ ...form, type: e.target.value as FlagType })}>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
              {flagId && <p className="text-[11px] text-slate-600 mt-1">Type is immutable after creation.</p>}
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Expiry date (optional)</label>
              <input className="input mt-1.5" type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
            </div>
          </div>
          {form.type !== 'BOOLEAN' && (
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Default value (JSON)</label>
              <textarea
                className="input mt-1.5 font-mono"
                rows={2}
                placeholder={form.type === 'STRING' ? '"blue"' : form.type === 'NUMBER' ? '42' : '{"theme":"dark"}'}
                value={form.defaultValue}
                onChange={(e) => setForm({ ...form, defaultValue: e.target.value })}
              />
              <p className="text-[11px] text-slate-500 mt-1">Served when the flag evaluates ON. Non-boolean flags return this payload instead of <code>true</code>.</p>
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-semibold text-white">Multivariate variants</h3>
              <p className="text-xs text-slate-500">Optional — users are deterministically bucketed across variants by weight.</p>
            </div>
            <button type="button" className="btn-ghost !py-1 !px-3 !text-xs" onClick={() => setVariants([...variants, { key: '', name: '', weight: 50 }])}>+ Add variant</button>
          </div>
          {variants.length === 0 ? (
            <p className="text-xs text-slate-600">No variants — flag serves a single value.</p>
          ) : (
            <div className="space-y-2">
              {variants.map((v, i) => (
                <div key={i} className="flex gap-2">
                  <input className="input !w-32 font-mono" placeholder="key" value={v.key} onChange={(e) => { const n = [...variants]; n[i] = { ...v, key: e.target.value }; setVariants(n); }} />
                  <input className="input flex-1" placeholder="Name" value={v.name} onChange={(e) => { const n = [...variants]; n[i] = { ...v, name: e.target.value }; setVariants(n); }} />
                  <input className="input !w-20" type="number" min={0} max={100} placeholder="weight" value={v.weight} onChange={(e) => { const n = [...variants]; n[i] = { ...v, weight: Number(e.target.value) }; setVariants(n); }} />
                  <button type="button" className="btn-danger !py-1 !px-2 !text-xs" onClick={() => setVariants(variants.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        {!flagId && (
        <GlassCard>
          <h3 className="font-semibold text-white mb-4">Initial environment state</h3>
          <div className="space-y-4">
            {ENVS.map((env) => (
              <div key={env} className="flex flex-wrap items-center gap-4 rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
                <label className="flex items-center gap-2.5 w-44 cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-500"
                    checked={envs[env].enabled}
                    onChange={(e) => setEnvs({ ...envs, [env]: { ...envs[env], enabled: e.target.checked } })}
                  />
                  <span className="text-sm font-mono text-slate-200">{env}</span>
                </label>
                <div className="flex-1 flex items-center gap-3 min-w-[200px]">
                  <input
                    type="range" min={0} max={100} step={1}
                    className="flex-1 accent-brand-500"
                    value={envs[env].rolloutPercentage}
                    onChange={(e) => setEnvs({ ...envs, [env]: { ...envs[env], rolloutPercentage: Number(e.target.value) } })}
                  />
                  <span className="font-mono text-sm text-brand-300 w-12 text-right">{envs[env].rolloutPercentage}%</span>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
        )}

        {error && <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</p>}
        <div className="flex gap-3">
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : flagId ? 'Save changes' : 'Create flag'}</button>
          <button type="button" className="btn-ghost" onClick={() => navigate(-1)}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
