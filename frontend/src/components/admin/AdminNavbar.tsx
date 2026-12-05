import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { getSocket } from '../../lib/socket';
import { ADMIN_NAV } from './AdminSidebar';

function titleFor(pathname: string): { title: string; crumb: string } {
  for (const g of ADMIN_NAV) for (const i of g.items) {
    if (i.to === '/admin' ? pathname === '/admin' : pathname.startsWith(i.to)) {
      return { title: i.label, crumb: g.title };
    }
  }
  return { title: 'Admin', crumb: 'Platform' };
}

export default function AdminNavbar({ onSearch }: { onSearch: () => void }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { title, crumb } = titleFor(location.pathname);
  const [live, setLive] = useState(false);
  const [notifs, setNotifs] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const profRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const s = getSocket();
    s.on('connect', () => setLive(true));
    s.on('disconnect', () => setLive(false));
    return () => { s.off('connect'); s.off('disconnect'); };
  }, []);

  const loadNotifs = async () => {
    try {
      const r = await api.get('/v1/admin/notifications');
      setNotifs(r.data.notifications.slice(0, 12));
      setUnread(r.data.unreadCount);
    } catch { /* ignore */ }
  };
  useEffect(() => { loadNotifs(); const t = setInterval(loadNotifs, 30000); return () => clearInterval(t); }, []);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setShowNotifs(false);
      if (profRef.current && !profRef.current.contains(e.target as Node)) setShowProfile(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const markAll = async () => { await api.post('/v1/admin/notifications/read-all'); loadNotifs(); };
  const markOne = async (id: string) => { await api.post(`/v1/admin/notifications/${id}/read`); loadNotifs(); };

  const SEV: Record<string, string> = { INFO: 'bg-blue-400', WARNING: 'bg-amber-400', CRITICAL: 'bg-red-400' };

  return (
    <header className="sticky top-0 z-20 glass !rounded-none !border-x-0 !border-t-0 px-4 sm:px-6 py-3 flex items-center gap-3">
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">{crumb}</p>
        <h1 className="text-base sm:text-lg font-bold text-white truncate">{title}</h1>
      </div>

      <button onClick={onSearch} className="hidden md:flex flex-1 max-w-md mx-auto items-center gap-2 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-sm text-slate-500 hover:border-white/20 transition">
        <span>⌕</span>
        <span className="flex-1 text-left">Search platform…</span>
        <kbd className="text-[10px] font-mono border border-white/10 rounded px-1.5 py-0.5">Ctrl K</kbd>
      </button>
      <button onClick={onSearch} className="md:hidden text-slate-400 text-lg px-2">⌕</button>

      <div className="flex-1 md:hidden" />

      <div className="flex items-center gap-1.5 sm:gap-3 ml-auto">
        <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
          <span className={`h-2 w-2 rounded-full ${live ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-slate-600'}`} />
          {live ? 'Live' : 'Offline'}
        </div>

        <div className="relative" ref={bellRef}>
          <button onClick={() => setShowNotifs(!showNotifs)} className="relative p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition">
            ♪
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-red-500 text-[9px] font-bold text-white flex items-center justify-center">{unread}</span>}
          </button>
          <AnimatePresence>
            {showNotifs && (
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="absolute right-0 mt-2 w-80 glass-strong p-2 z-50">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <p className="text-xs font-bold text-white">Notifications</p>
                  {unread > 0 && <button onClick={markAll} className="text-[11px] text-brand-400 hover:underline">Mark all read</button>}
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {notifs.length === 0 && <p className="text-xs text-slate-600 text-center py-6">No notifications yet.</p>}
                  {notifs.map((n) => (
                    <button key={n.id} onClick={() => markOne(n.id)} className={`w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/5 transition ${n.readAt ? 'opacity-50' : ''}`}>
                      <div className="flex items-center gap-2">
                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${SEV[n.severity] ?? 'bg-slate-500'}`} />
                        <p className="text-xs font-semibold text-slate-200 truncate flex-1">{n.title}</p>
                        <span className="text-[10px] text-slate-600 shrink-0">{new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      {n.body && <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 pl-3.5">{n.body}</p>}
                    </button>
                  ))}
                </div>
                <Link to="/admin/notifications" onClick={() => setShowNotifs(false)} className="block text-center text-[11px] text-brand-400 hover:underline py-2">View all</Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="relative" ref={profRef}>
          <button onClick={() => setShowProfile(!showProfile)} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5 transition">
            <div className="h-8 w-8 rounded-full bg-gradient-to-br from-red-500 to-rose-800 flex items-center justify-center text-xs font-bold text-white">
              {user?.name?.[0]?.toUpperCase() ?? 'A'}
            </div>
            <div className="hidden sm:block text-left">
              <p className="text-xs font-semibold text-white leading-tight">{user?.name}</p>
              <p className="text-[10px] text-slate-500 leading-tight">{user?.adminRole ?? user?.role}</p>
            </div>
          </button>
          <AnimatePresence>
            {showProfile && (
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="absolute right-0 mt-2 w-56 glass-strong p-2 z-50">
                <div className="px-3 py-2 border-b border-white/10 mb-1">
                  <p className="text-sm font-semibold text-white truncate">{user?.name}</p>
                  <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
                </div>
                <Link to="/admin/profile" onClick={() => setShowProfile(false)} className="block px-3 py-2 text-sm text-slate-300 hover:bg-white/5 rounded-lg">Profile</Link>
                <Link to="/dashboard" onClick={() => setShowProfile(false)} className="block px-3 py-2 text-sm text-slate-300 hover:bg-white/5 rounded-lg">Back to app</Link>
                <button onClick={logout} className="w-full text-left px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 rounded-lg">Sign out</button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
