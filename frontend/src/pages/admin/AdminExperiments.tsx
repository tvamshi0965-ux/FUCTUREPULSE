import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';
import KpiCard from '../../components/admin/KpiCard';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import Modal from '../../components/admin/Modal';

const TT = { background: '#0b1120', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 11 };
const STATUS_TONE: Record<string, any> = { DRAFT: 'slate', RUNNING: 'blue', PAUSED: 'amber', COMPLETED: 'green', STOPPED: 'red' };

export default function AdminExperiments() {
  const [experiments, setExperiments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<any>(null);

  const load = async () => {
    const r = await api.get('/v1/admin/experiments');
    setExperiments(r.data); setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const openDetail = async (id: string) => {
    const r = await api.get(`/v1/admin/experiments`); // list already includes stats
    setDetail(r.data.find((e: any) => e.id === id));
  };

  const active = experiments.filter((e) => e.status === 'RUNNING').length;
  const totalParticipants = experiments.reduce((s, e) => s + (e.stats ?? []).reduce((x: number, v: any) => x + v.exposures, 0), 0);
  const totalConversions = experiments.reduce((s, e) => s + (e.stats ?? []).reduce((x: number, v: any) => x + v.conversions, 0), 0);

  return (
    <div>
      <PageHeader title="A/B Experiments" subtitle="All experiments across organizations — variants, exposure, and conversion." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Experiments" value={experiments.length} icon="⚗" tone="violet" />
        <KpiCard label="Running" value={active} icon="▶" tone="blue" />
        <KpiCard label="Participants" value={totalParticipants} icon="☺" tone="cyan" />
        <KpiCard label="Conversion rate" value={totalParticipants ? Math.round((totalConversions / totalParticipants) * 1000) / 10 : 0} icon="◉" tone="green" sub="% overall" />
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : experiments.length === 0 ? <EmptyState title="No experiments" /> : (
          <table className="table-base">
            <thead><tr><th>Experiment</th><th>Project / Org</th><th>Variants</th><th>Participants</th><th>Conv.</th><th>Status</th><th>Goal</th><th /></tr></thead>
            <tbody>
              {experiments.map((e) => {
                const parts = (e.stats ?? []).reduce((s: number, v: any) => s + v.exposures, 0);
                const conv = (e.stats ?? []).reduce((s: number, v: any) => s + v.conversions, 0);
                return (
                  <tr key={e.id} className="cursor-pointer hover:bg-white/[0.02]" onClick={() => openDetail(e.id)}>
                    <td>
                      <p className="font-medium text-white">{e.name}</p>
                      <p className="text-xs text-slate-500">{e.hypothesis ?? ''}</p>
                    </td>
                    <td className="text-xs text-slate-400">{e.project?.name} · {e.project?.org?.name}</td>
                    <td>{e.variants?.length ?? 0}</td>
                    <td className="font-mono">{parts}</td>
                    <td className="font-mono">{parts ? `${((conv / parts) * 100).toFixed(1)}%` : '—'}</td>
                    <td><Badge tone={STATUS_TONE[e.status]}>{e.status}</Badge></td>
                    <td className="text-xs">{e.goalMetric ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </GlassCard>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.name} wide>
        {detail && (
          <div className="space-y-4">
            <p className="text-sm text-slate-400">{detail.hypothesis}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Status</p><Badge tone={STATUS_TONE[detail.status]}>{detail.status}</Badge></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Goal</p><p className="text-white font-semibold">{detail.goalMetric ?? '—'}</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Started</p><p className="text-white font-semibold">{new Date(detail.createdAt).toLocaleDateString()}</p></div>
              <div className="glass !rounded-xl p-3"><p className="text-slate-500">Owner</p><p className="text-white font-semibold truncate">{detail.createdBy?.email ?? '—'}</p></div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-500 mb-2">Variant performance</p>
              <div className="h-52">
                <ResponsiveContainer>
                  <BarChart data={(detail.stats ?? []).map((s: any) => ({ name: s.variant, exposures: s.exposures, conversions: s.conversions }))}>
                    <CartesianGrid stroke="#ffffff10" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#64748b', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip contentStyle={TT} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="exposures" fill="#5b72f2" radius={[6, 6, 0, 0]} name="Exposures" />
                    <Bar dataKey="conversions" fill="#34d399" radius={[6, 6, 0, 0]} name="Conversions" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
