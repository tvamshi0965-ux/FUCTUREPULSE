import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

export default function AdminK8s() {
  const [clusters, setClusters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/v1/admin/kubernetes').then((r) => { setClusters(r.data); setLoading(false); });
  }, []);

  const tone = (s: string) => s === 'HEALTHY' ? 'green' : s === 'UNREACHABLE' ? 'red' : 'slate';

  return (
    <div>
      <PageHeader title="Kubernetes Administration" subtitle="All registered clusters across organizations — health, reachability, and ownership." />
      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : clusters.length === 0 ? <EmptyState title="No clusters registered" /> : (
          <table className="table-base">
            <thead><tr><th>Cluster</th><th>Organization</th><th>Server</th><th>Namespace</th><th>Status</th><th>Last seen</th><th>Error</th></tr></thead>
            <tbody>
              {clusters.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium text-white">{c.name}</td>
                  <td className="text-xs text-slate-400">{c.org?.name}</td>
                  <td className="font-mono text-xs text-slate-500">{c.server}</td>
                  <td className="text-xs">{c.namespace}</td>
                  <td><Badge tone={tone(c.status) as any}>{c.status.toLowerCase()}</Badge></td>
                  <td className="text-xs text-slate-500">{c.lastSeenAt ? new Date(c.lastSeenAt).toLocaleString() : 'never'}</td>
                  <td className="text-xs text-red-400 max-w-[200px] truncate">{c.lastError ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>
      <p className="text-xs text-slate-600 mt-4">Tokens are AES-256-GCM encrypted at rest and never returned by any API. Cluster credentials are managed per-organization.</p>
    </div>
  );
}
