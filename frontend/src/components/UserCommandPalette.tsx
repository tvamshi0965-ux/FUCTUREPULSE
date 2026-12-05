import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../lib/api';
import { useProject } from '../context/ProjectContext';

type Result = { type: string; label: string; sub?: string; to: string };

const GROUPS = [
  { key: 'project', label: 'Projects', icon: '◫' },
  { key: 'flag', label: 'Feature Flags', icon: '⚑' },
  { key: 'deployment', label: 'Deployments', icon: '⟳' },
  { key: 'incident', label: 'Incidents', icon: '⚠' },
] as const;

export default function UserCommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [sel, setSel] = useState(0);
  const navigate = useNavigate();
  const { projects } = useProject();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setQ(''); setResults([]); setSel(0); setTimeout(() => inputRef.current?.focus(), 50); } }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      const needle = q.trim().toLowerCase();
      const out: Result[] = [];
      const [projs, incs, deps] = await Promise.allSettled([
        api.get('/projects'),
        api.get('/incidents'),
        api.get('/dashboard/deployments'),
      ]);
      if (projs.status === 'fulfilled') for (const p of (projs.value.data ?? []).filter((x: any) => x.name.toLowerCase().includes(needle)).slice(0, 5)) out.push({ type: 'project', label: p.name, sub: p.description ?? undefined, to: '/projects' });
      if (incs.status === 'fulfilled') for (const i of (incs.value.data ?? []).filter((x: any) => x.title.toLowerCase().includes(needle)).slice(0, 5)) out.push({ type: 'incident', label: i.title, sub: i.severity, to: '/incidents' });
      if (deps.status === 'fulfilled') for (const d of (deps.value.data ?? []).filter((x: any) => (x.flag?.key ?? '').toLowerCase().includes(needle)).slice(0, 5)) out.push({ type: 'deployment', label: `${d.flag?.key} @ ${d.environment}`, sub: d.status, to: '/deployments' });
      // Flags across the org's projects (client-side filter)
      const flagSearches = projects.slice(0, 4).map((p) =>
        api.get(`/projects/${p.id}/flags`).then((r) =>
          (r.data ?? []).filter((f: any) => f.key.toLowerCase().includes(needle) || f.name.toLowerCase().includes(needle)).slice(0, 3).map((f: any) => ({ type: 'flag', label: `${f.key} — ${f.name}`, sub: p.name, to: `/projects/${p.id}/flags/${f.id}` })),
        ).catch(() => []),
      );
      const flagResults = (await Promise.all(flagSearches)).flat();
      out.push(...flagResults);
      setResults(out.slice(0, 20));
      setSel(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q, open, projects]);

  const go = (r: Result) => { navigate(r.to); onClose(); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && results[sel]) go(results[sel]);
    if (e.key === 'Escape') onClose();
  };

  const grouped = GROUPS.map((g) => ({ ...g, items: results.filter((r) => r.type === g.key) })).filter((g) => g.items.length);

  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[15vh] p-4" onClick={onClose}>
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-strong w-full max-w-xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 border-b border-white/10">
              <span className="text-slate-500">⌕</span>
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKey}
                placeholder="Search projects, flags, deployments, incidents…"
                className="flex-1 bg-transparent py-4 text-sm text-white outline-none placeholder:text-slate-600"
              />
              <kbd className="text-[10px] font-mono text-slate-500 border border-white/10 rounded px-1.5 py-0.5">ESC</kbd>
            </div>
            <div className="max-h-[50vh] overflow-y-auto p-2">
              {q.trim().length < 2 ? (
                <p className="text-xs text-slate-600 text-center py-8">Search across your organization's projects, flags, deployments, and incidents.</p>
              ) : results.length === 0 ? (
                <p className="text-xs text-slate-600 text-center py-8">No results for “{q}”.</p>
              ) : (
                grouped.map((g) => (
                  <div key={g.key} className="mb-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600 px-2 py-1">{g.icon} {g.label}</p>
                    {g.items.map((r) => {
                      const idx = results.indexOf(r);
                      return (
                        <button key={idx} onClick={() => go(r)} onMouseEnter={() => setSel(idx)}
                          className={`w-full text-left flex items-center justify-between px-3 py-2 rounded-lg text-sm transition ${sel === idx ? 'bg-brand-600/20 text-white' : 'text-slate-300 hover:bg-white/5'}`}>
                          <span className="truncate">{r.label}</span>
                          {r.sub && <span className="text-[11px] text-slate-500 shrink-0 ml-3">{r.sub}</span>}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
            <div className="flex items-center gap-4 px-4 py-2.5 border-t border-white/10 text-[10px] text-slate-600">
              <span>↑↓ navigate</span><span>↵ open</span><span>esc close</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
