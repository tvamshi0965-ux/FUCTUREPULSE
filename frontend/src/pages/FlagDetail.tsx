import { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Badge, Spinner } from '../components/ui';
import EnvPanel from './flag/EnvPanel';
import TargetingPanel from './flag/TargetingPanel';
import DeploymentsPanel from './flag/DeploymentsPanel';
import type { FeatureFlag } from '../types';

export default function FlagDetail() {
  const { projectId, flagId } = useParams();
  const { user } = useAuth();
  const [flag, setFlag] = useState<FeatureFlag | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const r = await api.get(`/projects/${projectId}/flags/${flagId}`);
    setFlag(r.data);
    setLoading(false);
  }, [projectId, flagId]);

  useEffect(() => { load(); }, [load]);

  if (loading) return <Spinner />;
  if (!flag) return <p className="text-slate-400">Flag not found.</p>;

  const canWrite = user?.role !== 'VIEWER';

  return (
    <div className="space-y-6">
      <PageHeader
        title={<span className="font-mono">{flag.key}</span> as any}
        subtitle={flag.name}
        actions={
          <div className="flex gap-2">
            {canWrite && <Link to={`/projects/${projectId}/flags/${flag.id}/edit`} className="btn-ghost">Edit</Link>}
            <Link to={`/projects/${projectId}/flags`} className="btn-ghost">← All flags</Link>
          </div>
        }
      />

      {flag.description && (
        <GlassCard className="!py-3"><p className="text-sm text-slate-400">{flag.description}</p></GlassCard>
      )}

      <EnvPanel projectId={projectId!} flag={flag} onChange={load} />
      <TargetingPanel projectId={projectId!} flag={flag} onChange={load} />
      <DeploymentsPanel
        projectId={projectId!}
        flag={flag}
        deployments={flag.deployments ?? []}
        onChange={load}
      />

      <GlassCard>
        <h3 className="font-semibold text-white mb-3">SDK evaluation</h3>
        <p className="text-xs text-slate-500 mb-3">Call this from your app with an API key to check the flag for a user:</p>
        <pre className="font-mono text-xs bg-black/40 rounded-xl p-4 overflow-x-auto text-emerald-300">
{`curl "${location.origin}/api/v1/eval/flags/${flag.key}?environment=PRODUCTION&userId=u_123" \\
  -H "X-API-Key: fp_..."`}
        </pre>
      </GlassCard>
    </div>
  );
}
