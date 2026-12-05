import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

export default function AdminAudit() {
  const [data, setData] = useState<any>(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/audit-logs', { params: { q, page, pageSize: 25 } });
    setData(r.data);
  }, [q, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const exportCsv = () => {
    if (!data) return;
    const rows = [['timestamp', 'action', 'actor', 'role', 'metadata']];
    data.logs.forEach((l: any) => rows.push([l.createdAt, l.action, l.user?.email ?? 'system', l.user?.role ?? '', JSON.stringify(l.metadata ?? {})]));
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `featurepulse-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  return (
    <div>
      <PageHeader title="Audit Logs" subtitle="Immutable record of every admin and platform action." actions={<button className="btn-ghost" onClick={exportCsv}>Export CSV</button>} />

      <input className="input !w-72 mb-5" placeholder="Search actions…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />

      <GlassCard className="!p-0 overflow-hidden">
        {!data ? <Spinner /> : data.logs.length === 0 ? <EmptyState title="No audit entries" /> : (
          <>
            <table className="table-base">
              <thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Role</th><th>Metadata</th></tr></thead>
              <tbody>
                {data.logs.map((l: any) => (
                  <tr key={l.id}>
                    <td className="text-xs font-mono text-slate-500 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                    <td><Badge tone={l.action.includes('SUSPEND') || l.action.includes('ROLLBACK') || l.action.includes('KILL') ? 'red' : l.action.includes('CREATED') ? 'green' : 'blue'}>{l.action}</Badge></td>
                    <td className="text-xs">{l.user?.email ?? 'system'}</td>
                    <td className="text-xs text-slate-500">{l.user?.role ?? '—'}</td>
                    <td className="text-xs text-slate-500 max-w-[280px] truncate font-mono">{l.metadata ? JSON.stringify(l.metadata) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between px-4 py-3 border-t border-white/5 text-xs text-slate-500">
              <span>{data.total} entries · page {data.page}/{data.pages}</span>
              <div className="flex gap-2">
                <button className="btn-ghost !py-1 !px-3 !text-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
                <button className="btn-ghost !py-1 !px-3 !text-xs" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </GlassCard>
      <p className="text-xs text-slate-600 mt-4">Audit records are append-only — no admin API can modify or delete them.</p>
    </div>
  );
}
