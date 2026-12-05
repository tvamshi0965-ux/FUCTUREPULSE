import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import type { Incident } from '../types';

const SEV_TONE: Record<string, any> = { LOW: 'slate', MEDIUM: 'blue', HIGH: 'amber', CRITICAL: 'red' };
const STATUS_TONE: Record<string, any> = { OPEN: 'red', INVESTIGATING: 'amber', RESOLVED: 'green', CLOSED: 'slate' };

export default function Incidents() {
  const { selected } = useProject();
  const { user } = useAuth();
  const canWrite = ['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER', 'DEVELOPER', 'RELEASE_MANAGER'].includes(user?.role ?? '');
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<any>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', severity: 'MEDIUM', summary: '', projectId: '' });

  const load = useCallback(async () => {
    const r = await api.get('/incidents');
    setIncidents(r.data);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/incidents', { ...form, projectId: form.projectId || undefined });
    setShowForm(false);
    setForm({ title: '', severity: 'MEDIUM', summary: '', projectId: '' });
    load();
  };

  const patch = async (id: string, data: any) => {
    await api.patch(`/incidents/${id}`, data);
    load();
    if (openId === id) toggle(id);
  };

  const toggle = async (id: string) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    const r = await api.get('/incidents').then((x) => x.data.find((i: any) => i.id === id));
    setTimeline(r?.timeline ?? []);
  };

  const analyze = async (inc: Incident) => {
    setAiBusy(inc.id);
    try {
      const projectId = inc.project?.id ?? selected?.id;
      if (!projectId) return;
      await api.post(`/projects/${projectId}/ai/incident-analysis/${inc.id}`);
      await load();
      toggle(inc.id);
    } finally { setAiBusy(null); }
  };

  return (
    <div>
      <PageHeader
        title="Incidents"
        subtitle="Track incidents with severity, timeline, and AI-assisted root-cause analysis."
        actions={canWrite && <button className="btn-primary" onClick={() => setShowForm(!showForm)}>+ New incident</button>}
      />

      {showForm && (
        <GlassCard className="mb-6">
          <form onSubmit={create} className="grid sm:grid-cols-2 gap-4">
            <input className="input sm:col-span-2" placeholder="Incident title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <select className="input" value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
              {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => <option key={s}>{s}</option>)}
            </select>
            <select className="input" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
              <option value="">No project (org-wide)</option>
            </select>
            <textarea className="input sm:col-span-2" rows={2} placeholder="Summary" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
            <div className="sm:col-span-2 flex gap-2">
              <button className="btn-primary">Create</button>
              <button type="button" className="btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      {loading ? <Spinner /> : incidents.length === 0 ? (
        <GlassCard><EmptyState title="No incidents" hint="Incidents are auto-created on rollbacks; you can also file them manually." /></GlassCard>
      ) : (
        <div className="space-y-3">
          {incidents.map((inc) => (
            <GlassCard key={inc.id}>
              <div className="flex flex-wrap items-center gap-3 cursor-pointer" onClick={() => toggle(inc.id)}>
                <Badge tone={SEV_TONE[inc.severity]}>{inc.severity}</Badge>
                <Badge tone={STATUS_TONE[inc.status]}>{inc.status}</Badge>
                <span className="font-semibold text-white flex-1">{inc.title}</span>
                <span className="text-xs text-slate-500">{inc.project?.name ?? 'org-wide'} · {new Date(inc.createdAt).toLocaleString()}</span>
              </div>

              {openId === inc.id && (
                <div className="mt-4 space-y-4">
                  {inc.summary && <p className="text-sm text-slate-400">{inc.summary}</p>}
                  {inc.rootCause && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-sm text-amber-200">
                      <b>Probable cause:</b> {inc.rootCause}
                    </div>
                  )}
                  {canWrite && (
                    <div className="flex gap-2 flex-wrap">
                      {inc.status === 'OPEN' && <button className="btn-ghost !text-xs" onClick={() => patch(inc.id, { status: 'INVESTIGATING' })}>Investigate</button>}
                      {['OPEN', 'INVESTIGATING'].includes(inc.status) && <button className="btn-success !text-xs" onClick={() => patch(inc.id, { status: 'RESOLVED' })}>Resolve</button>}
                      {inc.status === 'RESOLVED' && <button className="btn-ghost !text-xs" onClick={() => patch(inc.id, { status: 'CLOSED' })}>Close</button>}
                      <button className="btn-primary !text-xs" disabled={aiBusy === inc.id} onClick={() => analyze(inc)}>
                        {aiBusy === inc.id ? 'Analyzing…' : 'AI root-cause'}
                      </button>
                    </div>
                  )}
                  {timeline && timeline.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Timeline</h4>
                      <div className="space-y-1.5">
                        {[...timeline].reverse().map((t: any, i: number) => (
                          <div key={i} className="flex gap-3 text-xs">
                            <span className="font-mono text-slate-500 w-36 shrink-0">{new Date(t.at).toLocaleString()}</span>
                            <Badge tone="blue">{t.event}</Badge>
                            <span className="text-slate-400">{t.detail}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
