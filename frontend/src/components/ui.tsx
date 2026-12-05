import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

export function GlassCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass p-5 ${className}`}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <motion.h1
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-2xl font-bold text-white"
        >
          {title}
        </motion.h1>
        {subtitle && <p className="text-sm text-slate-400 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

export function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      data-on={on}
      onClick={() => onChange(!on)}
      className="toggle"
    >
      <span />
    </button>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'green' | 'red' | 'amber' | 'blue' | 'purple' }) {
  const tones: Record<string, string> = {
    slate: 'bg-white/10 text-slate-300',
    green: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    red: 'bg-red-500/15 text-red-300 border border-red-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
    blue: 'bg-brand-500/15 text-brand-300 border border-brand-500/30',
    purple: 'bg-purple-500/15 text-purple-300 border border-purple-500/30',
  };
  return <span className={`badge ${tones[tone]}`}>{children}</span>;
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-16 text-slate-400 gap-3">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      {label}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="text-center py-14 text-slate-500">
      <div className="text-4xl mb-3">∅</div>
      <p className="font-medium text-slate-400">{title}</p>
      {hint && <p className="text-sm mt-1">{hint}</p>}
    </div>
  );
}

export function StatCard({ label, value, sub, icon }: { label: string; value: string | number; sub?: string; icon?: string }) {
  return (
    <GlassCard className="!p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="text-2xl font-bold text-white mt-1">{value}</p>
          {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
        </div>
        {icon && <span className="text-2xl opacity-60">{icon}</span>}
      </div>
    </GlassCard>
  );
}

export function EnvBadge({ env }: { env: string }) {
  const map: Record<string, 'blue' | 'purple' | 'amber' | 'red'> = {
    DEVELOPMENT: 'blue', TESTING: 'purple', STAGING: 'amber', PRODUCTION: 'red',
  };
  return <Badge tone={map[env] ?? 'slate'}>{env}</Badge>;
}
