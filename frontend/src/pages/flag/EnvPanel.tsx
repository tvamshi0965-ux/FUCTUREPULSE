import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { GlassCard, Badge, EnvBadge, Toggle, Spinner } from '../../components/ui';
import type { FeatureFlag } from '../../types';

export default function EnvPanel({ projectId, flag, onChange }: { projectId: string; flag: FeatureFlag; onChange: () => void }) {
  const { user } = useAuth();
  const canWrite = user?.role !== 'VIEWER';
  const [saving, setSaving] = useState<string | null>(null);

  const save = async (env: string, patch: Record<string, unknown>) => {
    const cfg = flag.environments.find((e) => e.environment === env);
    setSaving(env);
    try {
      await api.put(`/projects/${projectId}/flags/${flag.id}/environments/${env}`, {
        enabled: cfg?.enabled ?? false,
        rolloutPercentage: cfg?.rolloutPercentage ?? 0,
        killSwitch: cfg?.killSwitch ?? false,
        scheduledAt: cfg?.scheduledAt ?? null,
        ...patch,
      });
      onChange();
    } finally {
      setSaving(null);
    }
  };

  const kill = async (env: string, active: boolean) => {
    await api.post(`/projects/${projectId}/flags/${flag.id}/kill-switch`, { environment: env, active });
    onChange();
  };

  return (
    <GlassCard>
      <h3 className="font-semibold text-white mb-1">Environment configuration</h3>
      <p className="text-xs text-slate-500 mb-5">Rollout % uses sticky hashing — the same user always sees the same result.</p>
      <div className="space-y-4">
        {(['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'] as const).map((env) => {
          const cfg = flag.environments.find((e) => e.environment === env);
          const enabled = cfg?.enabled ?? false;
          const pct = cfg?.rolloutPercentage ?? 0;
          return (
            <div key={env} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
              <div className="flex flex-wrap items-center gap-3">
                <EnvBadge env={env} />
                <Toggle on={enabled && !cfg?.killSwitch} disabled={!canWrite || cfg?.killSwitch} onChange={(v) => save(env, { enabled: v })} />
                <span className="text-xs text-slate-400">{enabled ? (cfg?.killSwitch ? 'KILLED' : 'Enabled') : 'Disabled'}</span>
                <div className="flex-1" />
                {cfg?.scheduledAt && (
                  <Badge tone="blue">scheduled {new Date(cfg.scheduledAt).toLocaleString()}</Badge>
                )}
                <button
                  disabled={!canWrite}
                  onClick={() => kill(env, !cfg?.killSwitch)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition ${cfg?.killSwitch ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/20'}`}
                >
                  {cfg?.killSwitch ? 'Release kill switch' : 'Kill switch'}
                </button>
                <input
                  type="datetime-local"
                  disabled={!canWrite}
                  className="input !w-auto !py-1.5 !px-3 !text-xs"
                  value={cfg?.scheduledAt ? new Date(cfg.scheduledAt).toISOString().slice(0, 16) : ''}
                  onChange={(e) => save(env, { scheduledAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
                />
              </div>
              <div className="flex items-center gap-4 mt-3">
                <input
                  type="range" min={0} max={100} step={1}
                  disabled={!canWrite}
                  className="flex-1 accent-brand-500"
                  value={pct}
                  onChange={(e) => save(env, { rolloutPercentage: Number(e.target.value) })}
                />
                <span className="font-mono text-sm text-brand-300 w-12 text-right">{pct}%</span>
                {saving === env && <Spinner label="" />}
              </div>
            </div>
          );
        })}
      </div>
    </GlassCard>
  );
}
