import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';
import { toast } from '../../components/admin/Toast';

const SEV_TONE: Record<string, any> = { INFO: 'blue', WARNING: 'amber', CRITICAL: 'red' };

export default function AdminNotifications() {
  const [items, setItems] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/notifications');
    setItems(r.data.notifications); setUnread(r.data.unreadCount); setLoading(false);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  const shown = filter === 'unread' ? items.filter((n) => !n.readAt) : items;

  const markAll = async () => { await api.post('/v1/admin/notifications/read-all'); toast('All notifications marked read', 'success'); load(); };
  const markOne = async (id: string) => { await api.post(`/v1/admin/notifications/${id}/read`); load(); };

  return (
    <div>
      <PageHeader title="Notifications" subtitle="Platform events delivered to administrators — deployments, security, infrastructure." actions={
        unread > 0 ? <button className="btn-ghost" onClick={markAll}>Mark all read ({unread})</button> : undefined
      } />
      <div className="flex gap-2 mb-5">
        {(['all', 'unread'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-4 py-2 rounded-xl text-sm font-medium transition ${filter === f ? 'bg-red-600/20 text-red-200 border border-red-500/30' : 'text-slate-400 hover:bg-white/5'}`}>{f === 'all' ? 'All' : `Unread (${unread})`}</button>
        ))}
      </div>
      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : shown.length === 0 ? <EmptyState title="No notifications" /> : (
          <div className="divide-y divide-white/[0.05]">
            {shown.map((n) => (
              <button key={n.id} onClick={() => markOne(n.id)} className={`w-full text-left flex items-start gap-4 px-5 py-4 hover:bg-white/[0.02] transition ${n.readAt ? 'opacity-50' : ''}`}>
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${SEV_TONE[n.severity] ?? 'bg-slate-500'} ${!n.readAt ? 'shadow-[0_0_8px_currentColor]' : ''}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-white">{n.title}</p>
                    <Badge tone={SEV_TONE[n.severity] ?? 'slate'}>{n.severity}</Badge>
                    <Badge tone="purple">{n.type}</Badge>
                  </div>
                  {n.body && <p className="text-xs text-slate-500 mt-1">{n.body}</p>}
                </div>
                <span className="text-[10px] text-slate-600 shrink-0">{new Date(n.createdAt).toLocaleString()}</span>
              </button>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
