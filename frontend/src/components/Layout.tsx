import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import UserSidebar from './UserSidebar';
import UserCommandPalette from './UserCommandPalette';
import { ToastHost } from './admin/Toast';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import type { AppNotification } from '../types';

function titleFor(pathname: string): string {
  const map: [string, string][] = [
    ['/dashboard', 'Overview'], ['/projects', 'Projects'], ['/flags', 'Feature Flags'],
    ['/deployments', 'Deployments'], ['/rollback', 'Rollback Center'], ['/experiments', 'A/B Experiments'],
    ['/risk', 'AI Risk Analysis'], ['/incidents', 'Incidents'], ['/analytics', 'Analytics'],
    ['/kubernetes', 'Kubernetes'], ['/pipelines', 'CI/CD Pipelines'], ['/monitoring', 'Monitoring'],
    ['/team', 'Team'], ['/api-keys', 'API Keys'], ['/notifications', 'Notifications'],
    ['/settings', 'Settings'], ['/docs', 'Documentation'], ['/about', 'About'],
  ];
  return map.find(([p]) => pathname.startsWith(p))?.[1] ?? 'Dashboard';
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { projects, selected, setSelectedId } = useProject();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('fp_sidebar_collapsed') === '1');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [live, setLive] = useState(false);
  const [incidents, setIncidents] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const s = getSocket();
    s.on('connect', () => setLive(true));
    s.on('disconnect', () => setLive(false));
    return () => { s.off('connect'); s.off('disconnect'); };
  }, []);

  useEffect(() => {
    api.get('/incidents').then((r) => setIncidents((r.data ?? []).filter((i: any) => i.status === 'OPEN' || i.status === 'INVESTIGATING').length)).catch(() => {});
  }, []);

  const toggleCollapse = () => {
    setCollapsed((c) => { localStorage.setItem('fp_sidebar_collapsed', c ? '0' : '1'); return !c; });
  };

  return (
    <div className="min-h-screen flex bg-[#05070f]">
      <div className="aurora" />
      <motion.aside
        animate={{ width: collapsed ? 76 : 264 }}
        transition={{ type: 'spring', stiffness: 300, damping: 32 }}
        className="hidden lg:block fixed inset-y-0 left-0 z-30 border-r border-white/[0.07] bg-slate-950/70 backdrop-blur-xl"
      >
        <UserSidebar collapsed={collapsed} badges={{ incidents }} />
        <button onClick={toggleCollapse} className="absolute -right-3 top-20 h-6 w-6 rounded-full glass-strong flex items-center justify-center text-slate-400 hover:text-white text-xs transition z-40" title={collapsed ? 'Expand' : 'Collapse'}>
          {collapsed ? '›' : '‹'}
        </button>
      </motion.aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setMobileOpen(false)} />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: 'spring', stiffness: 350, damping: 32 }} className="fixed inset-y-0 left-0 z-50 w-[264px] border-r border-white/[0.07] bg-slate-950/95 backdrop-blur-xl lg:hidden">
              <UserSidebar collapsed={false} onNavigate={() => setMobileOpen(false)} badges={{ incidents }} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className={`flex-1 min-w-0 flex flex-col transition-[margin] duration-300 ${collapsed ? 'lg:ml-[76px]' : 'lg:ml-[264px]'}`}>
        <header className="sticky top-0 z-20 glass !rounded-none !border-x-0 !border-t-0 px-4 sm:px-6 py-3 flex items-center gap-3">
          <button className="lg:hidden text-slate-300 text-xl" onClick={() => setMobileOpen(true)}>☰</button>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">{selected?.name ?? 'Workspace'}</p>
            <h1 className="text-base sm:text-lg font-bold text-white truncate">{titleFor(location.pathname)}</h1>
          </div>

          {/* Project selector (navbar, mobile-friendly) */}
          {projects.length > 1 && (
            <select className="hidden sm:block input !w-auto !py-1.5 !px-2 !text-xs font-mono ml-2" value={selected?.id ?? ''} onChange={(e) => setSelectedId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}

          <button onClick={() => setPaletteOpen(true)} className="hidden md:flex flex-1 max-w-md mx-auto items-center gap-2 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-sm text-slate-500 hover:border-white/20 transition">
            <span>⌕</span><span className="flex-1 text-left">Search…</span>
            <kbd className="text-[10px] font-mono border border-white/10 rounded px-1.5 py-0.5">Ctrl K</kbd>
          </button>
          <button onClick={() => setPaletteOpen(true)} className="md:hidden text-slate-400 text-lg px-2">⌕</button>
          <div className="flex-1 md:hidden" />

          <div className="flex items-center gap-1.5 sm:gap-3 ml-auto">
            {user?.role === 'SUPER_ADMIN' || user?.adminRole ? (
              <Link to="/admin" className="hidden sm:flex items-center gap-1.5 text-[11px] font-semibold text-red-400 hover:text-red-300 border border-red-500/30 bg-red-500/10 rounded-lg px-2.5 py-1.5 transition">⛨ Admin</Link>
            ) : null}
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <span className={`h-2 w-2 rounded-full ${live ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-slate-600'}`} />
              {live ? 'Live' : 'Offline'}
            </div>
            <NotificationBell />
            <ProfileMenu user={user} logout={logout} />
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-6 max-w-[1500px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <UserCommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ToastHost />
    </div>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const r = await api.get('/notifications?pageSize=8');
        setItems(r.data.notifications);
        setUnread(r.data.unread);
      } catch { /* ignore */ }
    };
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const SEV: Record<string, string> = { INFO: 'text-blue-400', WARNING: 'text-amber-400', CRITICAL: 'text-red-400' };

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="relative p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition" aria-label="Notifications">
        <span className="text-lg">♪</span>
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-red-500 text-[10px] font-bold text-white flex items-center justify-center">{unread > 9 ? '9+' : unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="absolute right-0 mt-2 w-80 glass-strong p-2 z-50">
            <div className="flex items-center justify-between px-2 py-1.5">
              <p className="text-xs font-bold text-white">Notifications</p>
              <button className="text-[11px] text-brand-400 hover:underline" onClick={() => { navigate('/notifications'); setOpen(false); }}>View all</button>
            </div>
            <div className="max-h-80 overflow-y-auto">
              {items.length === 0 && <p className="text-xs text-slate-600 text-center py-6">No notifications</p>}
              {items.map((n) => (
                <button key={n.id} onClick={() => { if (n.link) navigate(n.link); setOpen(false); }} className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/5 transition">
                  <p className={`text-xs font-semibold ${n.readAt ? 'text-slate-400' : 'text-white'}`}>{n.title}</p>
                  {n.body && <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{n.body}</p>}
                  <p className={`text-[10px] mt-1 font-mono ${SEV[n.severity] ?? 'text-slate-500'}`}>{n.type} · {new Date(n.createdAt).toLocaleTimeString()}</p>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ProfileMenu({ user, logout }: { user: any; logout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5 transition">
        <div className="h-8 w-8 rounded-full bg-gradient-to-br from-brand-500 to-brand-800 flex items-center justify-center text-xs font-bold text-white">{user?.name?.[0]?.toUpperCase() ?? 'U'}</div>
        <div className="hidden sm:block text-left">
          <p className="text-xs font-semibold text-white leading-tight">{user?.name}</p>
          <p className="text-[10px] text-slate-500 leading-tight">{user?.role}</p>
        </div>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="absolute right-0 mt-2 w-56 glass-strong p-2 z-50">
            <div className="px-3 py-2 border-b border-white/10 mb-1">
              <p className="text-sm font-semibold text-white truncate">{user?.name}</p>
              <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
            </div>
            <Link to="/settings" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm text-slate-300 hover:bg-white/5 rounded-lg">Settings</Link>
            <Link to="/about" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm text-slate-300 hover:bg-white/5 rounded-lg">About</Link>
            <button onClick={logout} className="w-full text-left px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 rounded-lg">Sign out</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
