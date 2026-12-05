import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';

export interface NavItem { to: string; label: string; icon: string; end?: boolean }
export interface NavGroup { title: string; items: NavItem[] }

export const ADMIN_NAV: NavGroup[] = [
  {
    title: 'Main',
    items: [
      { to: '/admin', label: 'Overview', icon: '◈', end: true },
      { to: '/admin/analytics', label: 'Analytics', icon: '◔' },
      { to: '/admin/activity', label: 'Activity Center', icon: '≣' },
    ],
  },
  {
    title: 'Management',
    items: [
      { to: '/admin/users', label: 'Users', icon: '☺' },
      { to: '/admin/organizations', label: 'Organizations', icon: '▣' },
      { to: '/admin/projects', label: 'Projects', icon: '◫' },
      { to: '/admin/flags', label: 'Feature Flags', icon: '⚑' },
    ],
  },
  {
    title: 'Release Engineering',
    items: [
      { to: '/admin/deployments', label: 'Deployments', icon: '⟳' },
      { to: '/admin/rollback', label: 'Rollback Center', icon: '⟲' },
      { to: '/admin/ai', label: 'AI Risk Intelligence', icon: '◉' },
      { to: '/admin/experiments', label: 'A/B Experiments', icon: '⚗' },
    ],
  },
  {
    title: 'Infrastructure',
    items: [
      { to: '/admin/kubernetes', label: 'Kubernetes', icon: '☸' },
      { to: '/admin/cicd', label: 'CI/CD Pipelines', icon: '↻' },
      { to: '/admin/monitoring', label: 'Monitoring', icon: '◕' },
    ],
  },
  {
    title: 'Security',
    items: [
      { to: '/admin/security', label: 'Security Center', icon: '⛨' },
      { to: '/admin/roles', label: 'Roles & Permissions', icon: '⚿' },
      { to: '/admin/audit', label: 'Audit Logs', icon: '≡' },
    ],
  },
  {
    title: 'Platform',
    items: [
      { to: '/admin/notifications', label: 'Notifications', icon: '♪' },
      { to: '/admin/settings', label: 'Platform Settings', icon: '⚙' },
      { to: '/admin/profile', label: 'Admin Profile', icon: '☺' },
    ],
  },
];

export default function AdminSidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 py-5 border-b border-white/[0.07]">
        <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-red-500 via-rose-600 to-red-800 flex items-center justify-center font-bold text-white shadow-lg shadow-red-600/30">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M2 12h4l2-7 4 14 2-7h8" />
          </svg>
        </div>
        {!collapsed && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-w-0">
            <p className="font-bold text-white leading-tight truncate">FeaturePulse</p>
            <p className="text-[10px] text-red-400 font-mono font-semibold tracking-wider">SUPER ADMIN</p>
          </motion.div>
        )}
      </div>
      <nav className="flex-1 px-2.5 py-4 space-y-4 overflow-y-auto">
        {ADMIN_NAV.map((g) => (
          <div key={g.title}>
            {!collapsed && <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">{g.title}</p>}
            <div className="space-y-0.5">
              {g.items.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.end}
                  onClick={onNavigate}
                  title={collapsed ? n.label : undefined}
                  className={({ isActive }) =>
                    `relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition group ${
                      isActive
                        ? 'bg-red-600/15 text-red-200 border border-red-500/25'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200 border border-transparent'
                    } ${collapsed ? 'justify-center px-0' : ''}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="admin-nav-active"
                          className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r bg-red-400 shadow-[0_0_12px_rgba(248,113,113,0.8)]"
                          transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                        />
                      )}
                      <span className={`w-5 text-center text-sm transition-transform group-hover:scale-110 ${isActive ? 'text-red-300' : ''}`}>{n.icon}</span>
                      {!collapsed && <span className="truncate">{n.label}</span>}
                      {collapsed && <span className="absolute left-full ml-3 px-2 py-1 rounded-lg bg-slate-900 border border-white/10 text-xs text-slate-200 opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 shadow-xl">{n.label}</span>}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="px-3 py-4 border-t border-white/[0.07]">
        <a href="/docs" target="_blank" rel="noreferrer" className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] text-slate-500 hover:text-slate-300 hover:bg-white/[0.05] transition ${collapsed ? 'justify-center px-0' : ''}`} title="Documentation">
          <span className="w-5 text-center">✎</span>{!collapsed && 'Documentation'}
        </a>
      </div>
    </div>
  );
}
