import { useEffect, useState } from 'react';
import { Outlet, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from '../../context/AuthContext';
import AdminSidebar from '../../components/admin/AdminSidebar';
import AdminNavbar from '../../components/admin/AdminNavbar';
import CommandPalette from '../../components/admin/CommandPalette';
import { ToastHost } from '../../components/admin/Toast';

export default function AdminLayout() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('fp_admin_collapsed') === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const isAdmin = user?.role === 'SUPER_ADMIN' || !!user?.adminRole;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleCollapse = () => {
    setCollapsed((c) => {
      localStorage.setItem('fp_admin_collapsed', c ? '0' : '1');
      return !c;
    });
  };

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  const sidebarContent = (onNav?: () => void) => (
    <AdminSidebar collapsed={collapsed && !mobileOpen} onNavigate={onNav} />
  );

  return (
    <div className="min-h-screen flex bg-[#05070f]">
      <div className="aurora" />
      {/* Desktop sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 76 : 264 }}
        transition={{ type: 'spring', stiffness: 300, damping: 32 }}
        className="hidden lg:block fixed inset-y-0 left-0 z-30 border-r border-white/[0.07] bg-slate-950/70 backdrop-blur-xl"
      >
        {sidebarContent()}
        <button
          onClick={toggleCollapse}
          className="absolute -right-3 top-20 h-6 w-6 rounded-full glass-strong flex items-center justify-center text-slate-400 hover:text-white text-xs transition"
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          {collapsed ? '›' : '‹'}
        </button>
      </motion.aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setMobileOpen(false)} />
            <motion.aside
              initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 350, damping: 32 }}
              className="fixed inset-y-0 left-0 z-50 w-[264px] border-r border-white/[0.07] bg-slate-950/95 backdrop-blur-xl lg:hidden"
            >
              {sidebarContent(() => setMobileOpen(false))}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className={`flex-1 min-w-0 flex flex-col transition-[margin] duration-300 ${collapsed ? 'lg:ml-[76px]' : 'lg:ml-[264px]'}`}>
        <AdminNavbar onSearch={() => setPaletteOpen(true)} />
        <main className="flex-1 px-4 sm:px-6 py-6 max-w-[1600px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile top bar handled inside navbar; hamburger injected via floating button */}
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed bottom-5 left-5 z-40 h-12 w-12 rounded-2xl glass-strong flex items-center justify-center text-white text-lg shadow-2xl"
      >
        ☰
      </button>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ToastHost />
    </div>
  );
}
