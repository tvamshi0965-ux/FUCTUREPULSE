import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../lib/socket';
import { PageHeader, GlassCard, Badge, EmptyState, Spinner, EnvBadge, Toggle } from '../components/ui';
import type { FeatureFlag } from '../types';

export default function Flags() {
  const { projectId } = useParams();
  const { user } = useAuth();
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [envFilter, setEnvFilter] = useState<string>('ALL');
  const canWrite = user?.role !== 'VIEWER';

  const load = async () => {
    const r = await api.get(`/projects/${projectId}/flags`);
    setFlags(r.data);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [projectId]);

  useEffect(() => {
    const s = getSocket();
    const handler = () => load();
    s.on('flag:changed', handler);
    return () => { s.off('flag:changed', handler); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const toggleEnv = async (flag: FeatureFlag, env: string, enabled: boolean) => {
    const cfg = flag.environments.find((e) => e.environment === env);
    await api.put(`/projects/${projectId}/flags/${flag.id}/environments/${env}`, {
      enabled,
      rolloutPercentage: cfg?.rolloutPercentage ?? (enabled ? 100 : 0),
      killSwitch: cfg?.killSwitch ?? false,
    });
    load();
  };

  const visible = flags.filter((f) =>
    envFilter === 'ALL' ? true : f.environments.some((e) => e.environment === envFilter && e.enabled),
  );

  return (
    <div>
      <PageHeader
        title="Feature Flags"
        subtitle="Toggle features per environment. Changes propagate to all connected apps instantly."
        actions={canWrite && <Link to={`/projects/${projectId}/flags/new`} className="btn-primary">+ New flag</Link>}
      />

      <div className="flex gap-2 mb-5 flex-wrap">
        {['ALL', 'DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'].map((e) => (
          <button
            key={e}
            onClick={() => setEnvFilter(e)}
            className={`badge cursor-pointer transition ${envFilter === e ? 'bg-brand-600/30 text-brand-200 border border-brand-500/50' : 'bg-white/5 text-slate-400 border border-white/10 hover:bg-white/10'}`}
          >
            {e === 'ALL' ? 'All environments' : e}
          </button>
        ))}
      </div>

      {loading ? <Spinner /> : visible.length === 0 ? (
        <GlassCard><EmptyState title="No flags found" hint={canWrite ? 'Create your first feature flag to get started.' : ''} /></GlassCard>
      ) : (
        <div className="space-y-3">
          {visible.map((f) => (
            <GlassCard key={f.id} className="!p-0 overflow-hidden">
              <div className="flex flex-col lg:flex-row lg:items-center gap-4 p-5">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <Link to={`/projects/${projectId}/flags/${f.id}`} className="font-mono font-semibold text-brand-300 hover:text-brand-200">
                      {f.key}
                    </Link>
                    <span className="text-slate-500">·</span>
                    <span className="text-sm text-slate-300">{f.name}</span>
                    {f.environments.some((e) => e.killSwitch) && <Badge tone="red">kill switch</Badge>}
                    {(f._count?.deployments ?? 0) > 0 && <Badge tone="amber">canary</Badge>}
                  </div>
                  {f.description && <p className="text-xs text-slate-500 mt-1 line-clamp-1">{f.description}</p>}
                </div>

                <div className="flex flex-wrap gap-x-6 gap-y-3">
                  {(['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'] as const).map((env) => {
                    const cfg = f.environments.find((e) => e.environment === env);
                    const enabled = cfg?.enabled ?? false;
                    return (
                      <div key={env} className="flex items-center gap-2.5">
                        <EnvBadge env={env} />
                        <Toggle
                          on={enabled && !cfg?.killSwitch}
                          disabled={!canWrite || cfg?.killSwitch}
                          onChange={(v) => toggleEnv(f, env, v)}
                        />
                        {cfg && (
                          <span className="text-[11px] font-mono text-slate-500 w-9">{cfg.rolloutPercentage}%</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <Link to={`/projects/${projectId}/flags/${f.id}`} className="btn-ghost !py-2 !px-4 !text-xs shrink-0">
                  Manage →
                </Link>
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
