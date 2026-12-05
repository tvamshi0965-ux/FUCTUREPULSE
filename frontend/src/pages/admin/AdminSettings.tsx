import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner } from '../../components/ui';

const CATEGORIES = ['general', 'security', 'flags', 'deployments', 'ai', 'notifications'] as const;

export default function AdminSettings() {
  const [settings, setSettings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [cat, setCat] = useState<string>('general');
  const [edits, setEdits] = useState<Record<string, any>>({});
  const [saved, setSaved] = useState('');

  const load = useCallback(async () => {
    const r = await api.get('/v1/admin/settings');
    setSettings(r.data); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = settings.filter((s) => s.category === cat);
  const value = (s: any) => (edits[s.key] !== undefined ? edits[s.key] : s.value);

  const save = async (key: string, e: FormEvent) => {
    e.preventDefault();
    await api.patch('/v1/admin/settings', { key, value: edits[key] });
    setEdits((p) => { const n = { ...p }; delete n[key]; return n; });
    setSaved(key);
    setTimeout(() => setSaved(''), 2000);
    load();
  };

  const renderInput = (s: any) => {
    const v = value(s);
    if (typeof v === 'boolean') {
      return <input type="checkbox" checked={!!v} onChange={(e) => setEdits({ ...edits, [s.key]: e.target.checked })} className="h-4 w-4 accent-red-500" />;
    }
    if (Array.isArray(v)) {
      return <input className="input font-mono !text-xs" value={JSON.stringify(v)} onChange={(e) => { try { setEdits({ ...edits, [s.key]: JSON.parse(e.target.value) }); } catch { /* typing */ } }} />;
    }
    return <input className="input font-mono !text-xs" value={String(v ?? '')} onChange={(e) => setEdits({ ...edits, [s.key]: typeof v === 'number' ? Number(e.target.value) : e.target.value })} />;
  };

  if (loading) return <Spinner />;

  return (
    <div>
      <PageHeader title="Platform Settings" subtitle="Central configuration for security, flags, deployments, AI, and notifications." />

      <div className="flex gap-2 mb-5 flex-wrap">
        {CATEGORIES.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`px-4 py-2 rounded-xl text-sm font-medium capitalize transition ${cat === c ? 'bg-red-600/20 text-red-200 border border-red-500/30' : 'text-slate-400 hover:bg-white/5'}`}>{c}</button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((s) => (
          <GlassCard key={s.key} className="!p-4">
            <form onSubmit={(e) => save(s.key, e)} className="flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-white">{s.key}</p>
                  {s.isDefault && <Badge tone="slate">default</Badge>}
                  {saved === s.key && <Badge tone="green">saved</Badge>}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{s.description}</p>
              </div>
              <div className="w-64 shrink-0">{renderInput(s)}</div>
              {edits[s.key] !== undefined && <button className="btn-primary !py-1.5 !px-3 !text-xs">Save</button>}
            </form>
          </GlassCard>
        ))}
        {filtered.length === 0 && <GlassCard><p className="text-sm text-slate-500">No settings in this category.</p></GlassCard>}
      </div>
      <p className="text-xs text-slate-600 mt-4">AI API keys are write-only via the AI settings — they are never returned by the API.</p>
    </div>
  );
}
