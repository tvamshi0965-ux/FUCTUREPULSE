import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useProject } from '../context/ProjectContext';

export interface NavItem { to: string; label: string; icon: string; end?: boolean; badge?: number }
export interface NavGroup { title: string; items: NavItem[] }

export function buildNav(badges: { approvals?: number; incidents?: number } = {}): NavGroup[] {
  return [
    {
      title: 'Workspace',
      items: [
        { to: '/dashboard', label: 'Overview', icon: '◈', end: true },
        { to: '/projects', label: 'My Projects', icon: '◫' },
        { to: '/deployments', label: 'Deployments', icon: '⟳' },
      ],
    },
    {
      title: 'Feature Management',
      items: [
        { to: '/flags', label: 'Feature Flags', icon: '⚑' },
        { to: '/experiments', label: 'A/B Experiments', icon: '⚗' },
      ],
    },
    {
      title: 'Release Engineering',
      items: [
        { to: '/risk', label: 'AI Risk Analysis', icon: '◉' },
        { to: '/rollback', label: 'Rollback Center', icon: '⟲' },
      ],
    },
    {
      title: 'Intelligence',
      items: [
        { to: '/incidents', label: 'Incidents', icon: '⚠', badge: badges.incidents },
        { to: '/analytics', label: 'Analytics', icon: '◔' },
      ],
    },
    {
      title: 'Infrastructure',
      items: [
        { to: '/kubernetes', label: 'Kubernetes', icon: '☸' },
        { to: '/pipelines', label: 'CI/CD Pipelines', icon: '↻' },
        { to: '/monitoring', label: 'Monitoring', icon: '◕' },
      ],
    },
    {
      title: 'Team',
      items: [
        { to: '/team', label: 'Team Members', icon: '☺' },
        { to: '/api-keys', label: 'API Keys', icon: '🔑' },
      ],
    },
    {
      title: 'Settings',
      items: [
        { to: '/notifications', label: 'Notifications', icon: '♪' },
        { to: '/settings', label: 'Workspace Settings', icon: '⚙' },
        { to: '/docs', label: 'Documentation', icon: '✎' },
      ],
    },
  ];
}

export default function UserSidebar({ collapsed, onNavigate, badges }: { collapsed: boolean; onNavigate?: () => void; badges?: { approvals?: number; incidents?: number } }) {
  const { projects, selected, setSelectedId } = useProject();
  const nav = buildNav(badges);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 py-5 border-b border-white/[0.07]">
        <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 flex items-center justify-center font-bold text-white shadow-lg shadow-brand-600/30">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M2 12h4l2-7 4 14 2-7h8" />
          </svg>
        </div>
        {!collapsed && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-w-0">
            <p className="font-bold text-white leading-tight truncate">FeaturePulse</p>
            <p className="text-[10px] text-brand-400 font-mono font-semibold tracking-wider">WORKSPACE</p>
          </motion.div>
        )}
      </div>

      {!collapsed && projects.length > 0 && (
        <div className="px-3 pt-3">
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 px-1">Project</label>
          <select
            className="input !py-1.5 !px-2 !text-xs mt-1 font-mono"
            value={selected?.id ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}

      <nav className="flex-1 px-2.5 py-4 space-y-4 overflow-y-auto">
        {nav.map((g) => (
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
                        ? 'bg-brand-600/15 text-brand-200 border border-brand-500/25'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200 border border-transparent'
                    } ${collapsed ? 'justify-center px-0' : ''}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="user-nav-active"
                          className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r bg-brand-400 shadow-[0_0_12px_rgba(91,114,242,0.9)]"
                          transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                        />
                      )}
                      <span className={`w-5 text-center text-sm transition-transform group-hover:scale-110 ${isActive ? 'text-brand-300' : ''}`}>{n.icon}</span>
                      {!collapsed && <span className="truncate flex-1">{n.label}</span>}
                      {!collapsed && n.badge ? <span className="h-4 min-w-4 px-1 rounded-full bg-red-500/80 text-[9px] font-bold text-white flex items-center justify-center">{n.badge}</span> : null}
                      {collapsed && n.badge ? <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500" /> : null}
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
        <a href="/about" className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] text-slate-500 hover:text-slate-300 hover:bg-white/[0.05] transition ${collapsed ? 'justify-center px-0' : ''}`} title="About">
          <span className="w-5 text-center">ℹ</span>{!collapsed && 'About FeaturePulse'}
        </a>
      </div>
    </div>
  );
}
