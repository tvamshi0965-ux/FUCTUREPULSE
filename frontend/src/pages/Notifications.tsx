import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import type { AppNotification } from '../types';

const SEV_TONE: Record<string, any> = { INFO: 'blue', WARNING: 'amber', CRITICAL: 'red' };

export default function Notifications() {
  const [data, setData] = useState<{ notifications: AppNotification[]; unread: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const load = useCallback(async () => {
    const r = await api.get(`/notifications?unread=${unreadOnly}`);
    setData(r.data);
    setLoading(false);
  }, [unreadOnly]);

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const markRead = async (id: string) => {
    await api.post(`/notifications/${id}/read`);
    load();
  };

  const markAll = async () => {
    await api.post('/notifications/read-all');
    load();
  };

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle="Deployment events, rollbacks, risk alerts, and incidents."
        actions={
          <div className="flex gap-2">
            <button className={`badge cursor-pointer ${unreadOnly ? 'bg-brand-600/30 text-brand-200 border border-brand-500/50' : 'bg-white/5 text-slate-400 border border-white/10'}`} onClick={() => setUnreadOnly(!unreadOnly)}>
              Unread only
            </button>
            <button className="btn-ghost !text-xs" onClick={markAll}>Mark all read</button>
          </div>
        }
      />

      {loading || !data ? <Spinner /> : data.notifications.length === 0 ? (
        <GlassCard><EmptyState title={unreadOnly ? 'No unread notifications' : 'No notifications'} hint="Events like deployments, rollbacks, and incidents will appear here." /></GlassCard>
      ) : (
        <div className="space-y-2">
          {data.notifications.map((n) => (
            <GlassCard key={n.id} className={`${!n.readAt ? '!border-brand-500/30' : ''}`}>
              <div className="flex items-start gap-3">
                <Badge tone={SEV_TONE[n.severity] ?? 'blue'}>{n.severity}</Badge>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm ${!n.readAt ? 'font-semibold text-white' : 'text-slate-300'}`}>{n.title}</p>
                  {n.body && <p className="text-xs text-slate-500 mt-0.5">{n.body}</p>}
                  <p className="text-[11px] text-slate-600 mt-1 font-mono">{n.type} · {new Date(n.createdAt).toLocaleString()}</p>
                </div>
                {!n.readAt && (
                  <button className="btn-ghost !py-1 !px-2 !text-xs shrink-0" onClick={() => markRead(n.id)}>Mark read</button>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
