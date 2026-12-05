import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Sparkline, { AnimatedCounter } from './Sparkline';

const TONES: Record<string, { icon: string; glow: string; accent: string }> = {
  blue: { icon: 'bg-brand-500/15 text-brand-300 border-brand-500/30', glow: 'hover:shadow-brand-500/10', accent: '#5b72f2' },
  cyan: { icon: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30', glow: 'hover:shadow-cyan-500/10', accent: '#22d3ee' },
  violet: { icon: 'bg-violet-500/15 text-violet-300 border-violet-500/30', glow: 'hover:shadow-violet-500/10', accent: '#a78bfa' },
  green: { icon: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', glow: 'hover:shadow-emerald-500/10', accent: '#34d399' },
  amber: { icon: 'bg-amber-500/15 text-amber-300 border-amber-500/30', glow: 'hover:shadow-amber-500/10', accent: '#fbbf24' },
  red: { icon: 'bg-red-500/15 text-red-300 border-red-500/30', glow: 'hover:shadow-red-500/10', accent: '#f87171' },
};

interface Props {
  label: string;
  value: number;
  icon: string;
  tone?: keyof typeof TONES;
  sub?: ReactNode;
  trend?: { value: string; positive?: boolean };
  spark?: number[];
  to?: string;
  delay?: number;
}

export default function KpiCard({ label, value, icon, tone = 'blue', sub, trend, spark, to, delay = 0 }: Props) {
  const t = TONES[tone];
  const inner = (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4, ease: 'easeOut' }}
      whileHover={{ y: -3, transition: { duration: 0.15 } }}
      className={`glass relative overflow-hidden p-5 h-full transition-shadow duration-300 ${t.glow}`}
    >
      <div className="flex items-start justify-between mb-3">
        <div className={`h-10 w-10 rounded-xl border flex items-center justify-center text-lg ${t.icon}`}>{icon}</div>
        {trend && (
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${trend.positive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
            {trend.value}
          </span>
        )}
      </div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="text-2xl font-bold text-white mt-1"><AnimatedCounter value={value} /></p>
      {sub && <div className="text-[11px] text-slate-500 mt-1 leading-snug">{sub}</div>}
      {spark && spark.length > 1 && <div className="mt-3 -mx-1"><Sparkline data={spark} color={t.accent} height={32} /></div>}
      <div className="absolute -top-10 -right-10 h-28 w-28 rounded-full blur-3xl opacity-20" style={{ background: t.accent }} />
    </motion.div>
  );
  return to ? <Link to={to} className="block h-full">{inner}</Link> : inner;
}
