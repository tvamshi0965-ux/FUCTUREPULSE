import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

const ROLES = ['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER', 'DEVELOPER', 'RELEASE_MANAGER', 'VIEWER'];
const ADMIN_ROLES = ['PLATFORM_ADMIN', 'SECURITY_ADMIN', 'DEVOPS_ADMIN', 'SUPPORT_ADMIN', 'READONLY_ADMIN'];

export default function AdminUsers() {
  const [data, setData] = useState<any>(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/users', { params: { q, role, status, page, pageSize: 20 } });
    setData(r.data);
  }, [q, role, status, page]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const act = async (id: string, action: string) => {
    setBusy(id);
    try { await api.post(`/v1/admin/users/${id}/${action}`); load(); if (detail?.id === id) openDetail(id); }
    finally { setBusy(null); }
  };

  const openDetail = async (id: string) => {
    const r = await api.get(`/v1/admin/users/${id}`);
    setDetail(r.data);
  };

  const patchRole = async (id: string, field: 'role' | 'adminRole', value: string) => {
    await api.patch(`/v1/admin/users/${id}`, { [field]: value || null });
    load(); openDetail(id);
  };

  const del = async (id: string) => {
    if (!confirm('Permanently delete this user? This cannot be undone.')) return;
    await api.delete(`/v1/admin/users/${id}`);
    setDetail(null); load();
  };

  return (
    <div>
      <PageHeader title="User Management" subtitle="All users across every organization — suspend, activate, manage roles and sessions." />

      <div className="flex flex-wrap gap-3 mb-5">
        <input className="input !w-64" placeholder="Search name or email…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="input !w-48" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r}>{r}</option>)}
        </select>
        <select className="input !w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <GlassCard className="!p-0 overflow-hidden lg:col-span-2">
          {!data ? <Spinner /> : (
            <>
              <table className="table-base">
                <thead><tr><th>User</th><th>Role</th><th>Admin</th><th>Org</th><th>Status</th><th>Last login</th><th /></tr></thead>
                <tbody>
                  {data.users.map((u: any) => (
                    <tr key={u.id} className={`cursor-pointer ${detail?.id === u.id ? 'bg-brand-600/10' : ''}`} onClick={() => openDetail(u.id)}>
                      <td>
                        <p className="font-medium text-white">{u.name}</p>
                        <p className="text-xs text-slate-500">{u.email}</p>
                      </td>
                      <td><Badge tone="blue">{u.role}</Badge></td>
                      <td>{u.adminRole ? <Badge tone="red">{u.adminRole}</Badge> : <span className="text-xs text-slate-600">—</span>}</td>
                      <td className="text-xs text-slate-400">{u.org?.name ?? '—'}</td>
                      <td><Badge tone={u.status === 'ACTIVE' ? 'green' : 'red'}>{u.status}</Badge></td>
                      <td className="text-xs text-slate-500">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : 'never'}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {u.status === 'ACTIVE' ? (
                          <button className="text-xs text-red-400 hover:underline" disabled={busy === u.id} onClick={() => act(u.id, 'suspend')}>suspend</button>
                        ) : (
                          <button className="text-xs text-emerald-400 hover:underline" disabled={busy === u.id} onClick={() => act(u.id, 'activate')}>activate</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-center justify-between px-4 py-3 border-t border-white/5 text-xs text-slate-500">
                <span>{data.total} users · page {data.page}/{data.pages}</span>
                <div className="flex gap-2">
                  <button className="btn-ghost !py-1 !px-3 !text-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
                  <button className="btn-ghost !py-1 !px-3 !text-xs" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
                </div>
              </div>
            </>
          )}
        </GlassCard>

        <div>
          {!detail ? (
            <GlassCard><EmptyState title="Select a user" hint="Details, login history, and admin actions appear here." /></GlassCard>
          ) : (
            <GlassCard>
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="font-semibold text-white">{detail.name}</h3>
                  <p className="text-xs text-slate-500">{detail.email}</p>
                </div>
                <Badge tone={detail.status === 'ACTIVE' ? 'green' : 'red'}>{detail.status}</Badge>
              </div>
              <div className="space-y-2 text-xs text-slate-400 mb-4">
                <p>ID: <span className="font-mono">{detail.id.slice(0, 8)}…</span></p>
                <p>Org: {detail.org?.name} · joined {new Date(detail.createdAt).toLocaleDateString()}</p>
                <p>Flags owned: {detail._count.flags} · deployments: {detail._count.deployments} · evals 24h: {detail.evals24h}</p>
                <p>Active sessions: {detail._count.refreshTokens}</p>
              </div>
              <div className="space-y-3 mb-4">
                <div>
                  <label className="text-[11px] font-semibold uppercase text-slate-500">Tenant role</label>
                  <select className="input mt-1 !text-xs" value={detail.role} onChange={(e) => patchRole(detail.id, 'role', e.target.value)}>
                    {ROLES.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold uppercase text-slate-500">Admin role</label>
                  <select className="input mt-1 !text-xs" value={detail.adminRole ?? ''} onChange={(e) => patchRole(detail.id, 'adminRole', e.target.value)}>
                    <option value="">None</option>
                    {ADMIN_ROLES.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-ghost !text-xs" onClick={() => act(detail.id, 'revoke-sessions')}>Revoke sessions</button>
                <button className="btn-danger !text-xs" onClick={() => del(detail.id)}>Delete</button>
              </div>
              {detail.loginHistory?.length > 0 && (
                <div className="mt-4">
                  <h4 className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Recent logins</h4>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {detail.loginHistory.slice(0, 8).map((l: any) => (
                      <div key={l.id} className="text-[11px] flex justify-between">
                        <span className={l.success ? 'text-emerald-400' : 'text-red-400'}>{l.success ? '✓' : '✗'} {l.ip ?? '—'}</span>
                        <span className="text-slate-600">{new Date(l.createdAt).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}
