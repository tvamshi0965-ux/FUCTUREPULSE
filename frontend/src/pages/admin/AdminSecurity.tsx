import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

const SEV_TONE: Record<string, any> = { INFO: 'blue', WARNING: 'amber', CRITICAL: 'red' };

export default function AdminSecurity() {
  const [events, setEvents] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [logins, setLogins] = useState<any[]>([]);
  const [tab, setTab] = useState<'events' | 'sessions' | 'logins'>('events');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [e, s, l] = await Promise.all([
      api.get('/v1/admin/security/events'),
      api.get('/v1/admin/sessions'),
      api.get('/v1/admin/login-history'),
    ]);
    setEvents(e.data); setSessions(s.data); setLogins(l.data); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const resolve = async (id: string) => {
    await api.post(`/v1/admin/security/events/${id}/resolve`);
    load();
  };

  const revoke = async (id: string) => {
    await api.post(`/v1/admin/sessions/${id}/revoke`);
    load();
  };

  return (
    <div>
      <PageHeader title="Security Center" subtitle="Security events, active sessions, and login history across the platform." />

      <div className="flex gap-2 mb-5">
        {(['events', 'sessions', 'logins'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-4 py-2 rounded-xl text-sm font-medium transition ${tab === t ? 'bg-red-600/20 text-red-200 border border-red-500/30' : 'text-slate-400 hover:bg-white/5'}`}>
            {t === 'events' ? `Security events (${events.length})` : t === 'sessions' ? `Active sessions (${sessions.length})` : `Login history (${logins.length})`}
          </button>
        ))}
      </div>

      {loading ? <Spinner /> : tab === 'events' ? (
        <GlassCard className="!p-0 overflow-hidden">
          {events.length === 0 ? <EmptyState title="No security events" /> : (
            <table className="table-base">
              <thead><tr><th>Type</th><th>Severity</th><th>Actor</th><th>Target</th><th>Detail</th><th>When</th><th /></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="font-mono text-xs">{e.type}</td>
                    <td><Badge tone={SEV_TONE[e.severity]}>{e.severity}</Badge></td>
                    <td className="text-xs">{e.actorEmail ?? '—'}</td>
                    <td className="text-xs text-slate-500">{e.targetType ?? '—'} {e.targetId ? e.targetId.slice(0, 8) : ''}</td>
                    <td className="text-xs text-slate-500 max-w-[200px] truncate">{JSON.stringify(e.detail ?? '')}</td>
                    <td className="text-xs text-slate-500">{new Date(e.createdAt).toLocaleString()}</td>
                    <td>{!e.resolvedAt && <button className="text-xs text-brand-400 hover:underline" onClick={() => resolve(e.id)}>resolve</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>
      ) : tab === 'sessions' ? (
        <GlassCard className="!p-0 overflow-hidden">
          {sessions.length === 0 ? <EmptyState title="No active sessions" /> : (
            <table className="table-base">
              <thead><tr><th>User</th><th>Org</th><th>Role</th><th>Created</th><th>Expires</th><th /></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td><p className="text-white">{s.name}</p><p className="text-xs text-slate-500">{s.email}</p></td>
                    <td className="text-xs">{s.org}</td>
                    <td><Badge tone="blue">{s.role}</Badge></td>
                    <td className="text-xs text-slate-500">{new Date(s.createdAt).toLocaleString()}</td>
                    <td className="text-xs text-slate-500">{new Date(s.expiresAt).toLocaleDateString()}</td>
                    <td><button className="text-xs text-red-400 hover:underline" onClick={() => revoke(s.id)}>revoke</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>
      ) : (
        <GlassCard className="!p-0 overflow-hidden">
          {logins.length === 0 ? <EmptyState title="No login history" /> : (
            <table className="table-base">
              <thead><tr><th>Email</th><th>Result</th><th>Reason</th><th>IP</th><th>When</th></tr></thead>
              <tbody>
                {logins.map((l) => (
                  <tr key={l.id}>
                    <td className="text-sm">{l.email}</td>
                    <td><Badge tone={l.success ? 'green' : 'red'}>{l.success ? 'success' : 'failed'}</Badge></td>
                    <td className="text-xs text-slate-500">{l.reason ?? '—'}</td>
                    <td className="font-mono text-xs text-slate-500">{l.ip ?? '—'}</td>
                    <td className="text-xs text-slate-500">{new Date(l.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GlassCard>
      )}
    </div>
  );
}
