import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { PageHeader, GlassCard, Spinner, EmptyState, Badge } from '../components/ui';
import type { AuditLog } from '../types';
import { useProject } from '../context/ProjectContext';

export default function AuditLogs() {
  const { projectId: pid } = useParams();
  const { selected } = useProject();
  const projectId = pid ?? selected?.id ?? '';
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ logs: AuditLog[]; total: number; pages: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(params.get('search') ?? '');

  const page = Number(params.get('page') ?? 1);

  const load = async () => {
    if (!projectId) { setLoading(false); return; }
    setLoading(true);
    const r = await api.get(`/projects/${projectId}/audit-logs`, {
      params: { page, search: params.get('search') || undefined },
    });
    setData(r.data);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [projectId, page, params.get('search')]);

  const actionTone = (a: string) =>
    a.includes('ROLLBACK') || a.includes('KILL') || a.includes('DELETE') ? 'red'
    : a.includes('CREATED') || a.includes('STARTED') || a.includes('ACTIVATION') ? 'green'
    : 'slate';

  return (
    <div>
      <PageHeader title="Audit Logs" subtitle="Every flag change, rollout, deployment, and rollback — searchable and immutable." />

      <GlassCard className="mb-5">
        <form
          className="flex gap-3"
          onSubmit={(e) => { e.preventDefault(); setParams(search ? { search } : {}); }}
        >
          <input className="input" placeholder="Search action, user, flag…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn-primary">Search</button>
          {params.get('search') && <button type="button" className="btn-ghost" onClick={() => { setSearch(''); setParams({}); }}>Clear</button>}
        </form>
      </GlassCard>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : !data || data.logs.length === 0 ? (
          <EmptyState title="No audit entries" hint="Actions will appear here as your team manages flags." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Flag</th><th>Details</th></tr></thead>
              <tbody>
                {data.logs.map((l) => (
                  <tr key={l.id}>
                    <td className="text-xs text-slate-500 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                    <td className="text-sm">{l.user?.name ?? 'system'}<span className="block text-[11px] text-slate-500">{l.user?.email}</span></td>
                    <td><Badge tone={actionTone(l.action) as any}>{l.action.replace(/_/g, ' ')}</Badge></td>
                    <td className="font-mono text-xs text-brand-300">{l.flag?.key ?? '—'}</td>
                    <td className="text-xs text-slate-500 max-w-xs truncate font-mono">{l.metadata ? JSON.stringify(l.metadata) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-5">
          <button className="btn-ghost !py-1.5 !px-3 !text-xs" disabled={page <= 1} onClick={() => { const p = new URLSearchParams(params); p.set('page', String(page - 1)); setParams(p); }}>← Prev</button>
          <span className="text-sm text-slate-400">Page {page} of {data.pages} · {data.total} entries</span>
          <button className="btn-ghost !py-1.5 !px-3 !text-xs" disabled={page >= data.pages} onClick={() => { const p = new URLSearchParams(params); p.set('page', String(page + 1)); setParams(p); }}>Next →</button>
        </div>
      )}
    </div>
  );
}
