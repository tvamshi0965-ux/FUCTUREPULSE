import { PageHeader, GlassCard } from '../components/ui';

export default function Settings() {
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" subtitle="Organization and platform preferences." />
      <div className="space-y-5">
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Organization</h3>
          <p className="text-sm text-slate-400">Your organization groups all projects, users, and audit logs. Organization management is handled by your admin via the Team page.</p>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Real-time updates</h3>
          <p className="text-sm text-slate-400">Flag changes are broadcast over Socket.IO the moment they are saved — connected SDKs and dashboards see updates without polling or restarts. Redis pub/sub keeps multi-instance deployments consistent.</p>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Evaluation caching</h3>
          <p className="text-sm text-slate-400">Flag snapshots are cached in Redis (TTL configurable via <code className="font-mono text-xs">FLAG_CACHE_TTL</code>) and invalidated on every write.</p>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-1">Danger zone</h3>
          <p className="text-sm text-slate-400">Kill switches and rollbacks are available per-flag on each flag's detail page. Audit logs retain full history.</p>
        </GlassCard>
      </div>
    </div>
  );
}
