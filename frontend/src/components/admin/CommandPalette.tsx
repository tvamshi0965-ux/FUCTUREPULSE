import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../../lib/api';

type Result = { type: string; label: string; sub?: string; to: string };

const GROUPS = [
  { key: 'user', label: 'Users', icon: '☺' },
  { key: 'org', label: 'Organizations', icon: '▣' },
  { key: 'project', label: 'Projects', icon: '◫' },
  { key: 'flag', label: 'Feature Flags', icon: '⚑' },
  { key: 'deployment', label: 'Deployments', icon: '⟳' },
] as const;

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [sel, setSel] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setQ(''); setResults([]); setSel(0); setTimeout(() => inputRef.current?.focus(), 50); } }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      const term = encodeURIComponent(q.trim());
      const [users, orgs, projects, flags, deps] = await Promise.allSettled([
        api.get(`/v1/admin/users?q=${term}&pageSize=5`),
        api.get(`/v1/admin/organizations?q=${term}`),
        api.get(`/v1/admin/projects?q=${term}`),
        api.get(`/v1/admin/flags?q=${term}`),
        api.get(`/v1/admin/deployments?q=${term}`),
      ]);
      const out: Result[] = [];
      if (users.status === 'fulfilled') for (const u of users.value.data.users ?? []) out.push({ type: 'user', label: `${u.name} — ${u.email}`, sub: u.role, to: '/admin/users' });
      if (orgs.status === 'fulfilled') for (const o of (orgs.value.data ?? []).slice(0, 5)) out.push({ type: 'org', label: o.name, sub: `${o.memberCount} members`, to: '/admin/organizations' });
      if (projects.status === 'fulfilled') for (const p of (projects.value.data ?? []).slice(0, 5)) out.push({ type: 'project', label: p.name, sub: p.org?.name, to: '/admin/projects' });
      if (flags.status === 'fulfilled') for (const f of (flags.value.data ?? []).slice(0, 5)) out.push({ type: 'flag', label: `${f.key} — ${f.name}`, sub: f.project?.name, to: '/admin/flags' });
      if (deps.status === 'fulfilled') for (const d of (deps.value.data ?? []).slice(0, 5)) out.push({ type: 'deployment', label: `${d.flag?.key} @ ${d.environment}`, sub: d.status, to: '/admin/deployments' });
      setResults(out.slice(0, 20));
      setSel(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q, open]);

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
                placeholder="Search users, orgs, projects, flags, deployments…"
                className="flex-1 bg-transparent py-4 text-sm text-white outline-none placeholder:text-slate-600"
              />
              <kbd className="text-[10px] font-mono text-slate-500 border border-white/10 rounded px-1.5 py-0.5">ESC</kbd>
            </div>
            <div className="max-h-[50vh] overflow-y-auto p-2">
              {q.trim().length < 2 ? (
                <p className="text-xs text-slate-600 text-center py-8">Type at least 2 characters to search across the platform.</p>
              ) : results.length === 0 ? (
                <p className="text-xs text-slate-600 text-center py-8">No results for “{q}”.</p>
              ) : (
                grouped.map((g) => (
                  <div key={g.key} className="mb-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600 px-2 py-1">{g.icon} {g.label}</p>
                    {g.items.map((r) => {
                      const idx = results.indexOf(r);
                      return (
                        <button
                          key={idx}
                          onClick={() => go(r)}
                          onMouseEnter={() => setSel(idx)}
                          className={`w-full text-left flex items-center justify-between px-3 py-2 rounded-lg text-sm transition ${sel === idx ? 'bg-brand-600/20 text-white' : 'text-slate-300 hover:bg-white/5'}`}
                        >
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
