import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

const FILTERS = ['all', 'audit', 'login', 'LOGIN', 'LOGIN_FAILED', 'KILL_SWITCH', 'SUSPEND', 'ROLLBACK', 'DEPLOYMENT'] as const;

export default function AdminActivity() {
  const [feed, setFeed] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/activity?limit=60');
    setFeed(r.data); setLoading(false);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  const filtered = filter === 'all' ? feed : feed.filter((a) =>
    filter === 'audit' ? a.type === 'audit' :
    filter === 'login' ? a.type === 'login' :
    a.action?.includes(filter),
  );

  const icon = (a: any) => {
    const act = a.action ?? '';
    if (act.includes('SUSPEND') || act.includes('ROLLBACK') || act.includes('KILL') || act.includes('DELETE') || act.includes('FAILED')) return '🔴';
    if (act.includes('CREATED') || act.includes('COMPLETED') || act.includes('ACTIVATED')) return '🟢';
    if (a.type === 'login') return a.detail?.reason ? '🟠' : '🔵';
    return '⚪';
  };

  return (
    <div>
      <PageHeader title="Activity Center" subtitle="Real-time stream of platform events — audits, logins, deployments, security actions." />
      <div className="flex gap-2 mb-5 flex-wrap">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${filter === f ? 'bg-red-600/20 text-red-200 border border-red-500/30' : 'text-slate-400 hover:bg-white/5'}`}>{f === 'all' ? 'All' : f.replace('_', ' ')}</button>
        ))}
      </div>
      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : filtered.length === 0 ? <EmptyState title="No activity" /> : (
          <div className="divide-y divide-white/[0.05]">
            {filtered.map((a, i) => (
              <div key={i} className="flex items-start gap-4 px-5 py-3.5 hover:bg-white/[0.02] transition">
                <span className="text-base mt-0.5">{icon(a)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-slate-200">
                    <span className="font-mono text-[11px] font-semibold text-brand-300">{a.action}</span>
                    <span className="text-slate-500"> · {a.actor}</span>
                  </p>
                  {a.detail && <p className="text-[11px] text-slate-500 font-mono mt-0.5 truncate">{JSON.stringify(a.detail).slice(0, 120)}</p>}
                </div>
                <div className="text-right shrink-0">
                  <Badge tone={a.type === 'login' ? 'blue' : 'purple'}>{a.type}</Badge>
                  <p className="text-[10px] text-slate-600 mt-1">{new Date(a.at).toLocaleString()}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
