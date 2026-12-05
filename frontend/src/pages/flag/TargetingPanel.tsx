import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { GlassCard, Badge, Toggle, EmptyState } from '../../components/ui';
import type { FeatureFlag, Environment } from '../../types';

const OPS = ['eq', 'neq', 'in', 'contains', 'exists'] as const;
const COMMON_ATTRS = ['userId', 'country', 'role', 'plan', 'email', 'custom:betaTester', 'custom:tenantId'];

export default function TargetingPanel({ projectId, flag, onChange }: { projectId: string; flag: FeatureFlag; onChange: () => void }) {
  const { user } = useAuth();
  const canWrite = user?.role !== 'VIEWER';
  const [env, setEnv] = useState<Environment>('PRODUCTION');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ attribute: 'country', operator: 'eq' as (typeof OPS)[number], value: '', priority: 0 });

  const rules = flag.targetingRules.filter((r) => r.environment === env);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    let value: unknown = form.value;
    if (form.operator === 'in') {
      try { value = JSON.parse(form.value); } catch { value = form.value.split(',').map((s) => s.trim()); }
    } else if (form.operator === 'exists') {
      value = null;
    }
    await api.post(`/projects/${projectId}/flags/${flag.id}/targeting-rules`, {
      environment: env,
      attribute: form.attribute,
      operator: form.operator,
      value,
      priority: form.priority,
      enabled: true,
    });
    setShowForm(false);
    onChange();
  };

  const patch = async (ruleId: string, data: Record<string, unknown>) => {
    await api.patch(`/projects/${projectId}/flags/${flag.id}/targeting-rules/${ruleId}`, data);
    onChange();
  };

  const remove = async (ruleId: string) => {
    if (!confirm('Delete this targeting rule?')) return;
    await api.delete(`/projects/${projectId}/flags/${flag.id}/targeting-rules/${ruleId}`);
    onChange();
  };

  return (
    <GlassCard>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold text-white">Targeting rules</h3>
          <p className="text-xs text-slate-500">Rules are evaluated by priority (lower first). A match forces the flag ON.</p>
        </div>
        <div className="flex gap-2">
          {(['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'] as const).map((e) => (
            <button key={e} onClick={() => setEnv(e)}
              className={`badge cursor-pointer ${env === e ? 'bg-brand-600/30 text-brand-200 border border-brand-500/50' : 'bg-white/5 text-slate-400 border border-white/10'}`}>
              {e}
            </button>
          ))}
        </div>
      </div>

      {rules.length === 0 ? (
        <EmptyState title={`No rules for ${env}`} hint="Without rules, the flag serves by rollout percentage only." />
      ) : (
        <div className="space-y-2 mb-4">
          {rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-4 py-3">
              <span className="font-mono text-xs text-slate-500 w-8">#{r.priority}</span>
              <code className="font-mono text-sm text-brand-300">{r.attribute}</code>
              <Badge tone="purple">{r.operator}</Badge>
              {r.operator !== 'exists' && <code className="font-mono text-xs text-slate-400">{JSON.stringify(r.value)}</code>}
              <div className="flex-1" />
              <Toggle on={r.enabled} disabled={!canWrite} onChange={(v) => patch(r.id, { enabled: v })} />
              {canWrite && <button onClick={() => remove(r.id)} className="text-xs text-red-400 hover:text-red-300 px-2">✕</button>}
            </div>
          ))}
        </div>
      )}

      {canWrite && (
        <>
          {showForm ? (
            <form onSubmit={create} className="rounded-xl border border-brand-500/30 bg-brand-600/5 p-4 grid sm:grid-cols-2 gap-3">
              <select className="input" value={form.attribute} onChange={(e) => setForm({ ...form, attribute: e.target.value })}>
                {COMMON_ATTRS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <input className="input" type="number" min={0} placeholder="Priority (0 = first)" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })} />
              <select className="input" value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value as any })}>
                {OPS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              {form.operator !== 'exists' && (
                <input className="input font-mono" placeholder={form.operator === 'in' ? '["US","CA"] or US,CA' : 'value'} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} required />
              )}
              <div className="sm:col-span-2 flex gap-2">
                <button className="btn-primary !py-2">Add rule</button>
                <button type="button" className="btn-ghost !py-2" onClick={() => setShowForm(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            <button className="btn-ghost !text-xs" onClick={() => setShowForm(true)}>+ Add targeting rule for {env}</button>
          )}
        </>
      )}
    </GlassCard>
  );
}
