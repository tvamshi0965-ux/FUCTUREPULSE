import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';

const FEATURES = [
  { icon: '⚡', title: 'Real-time flags', desc: 'Toggle features instantly across environments — no restarts, no redeploys.' },
  { icon: '📈', title: 'Canary deployments', desc: 'Roll out to 5% → 10% → 25% → 50% → 100% with sticky user bucketing.' },
  { icon: '🎯', title: 'Precise targeting', desc: 'Target by country, role, plan, or any custom user attribute.' },
  { icon: '🛡️', title: 'Instant rollback', desc: 'One-click rollback and kill switches protect production at any stage.' },
  { icon: '📊', title: 'Live analytics', desc: 'Exposure stats, serve rates, and deployment health in real time.' },
  { icon: '🔌', title: 'SDK-ready API', desc: 'Simple REST + WebSocket API for any language or framework.' },
];

export default function Landing() {
  return (
    <div className="min-h-screen relative">
      <div className="aurora" />
      <nav className="relative z-10 flex items-center justify-between px-6 sm:px-12 py-5 max-w-6xl mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 flex items-center justify-center font-bold text-white">⚡</div>
          <span className="font-bold text-white text-lg">FeaturePulse</span>
        </div>
        <div className="flex gap-3">
          <Link to="/login" className="btn-ghost !py-2">Sign in</Link>
          <Link to="/register" className="btn-primary !py-2">Get started</Link>
        </div>
      </nav>

      <main className="relative z-10 max-w-6xl mx-auto px-6 sm:px-12 pt-16 pb-24">
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="text-center">
          <span className="badge bg-brand-500/15 text-brand-300 border border-brand-500/30 mb-6">DevOps · Release Engineering</span>
          <h1 className="text-4xl sm:text-6xl font-extrabold text-white leading-tight tracking-tight">
            Ship features<br />
            <span className="bg-gradient-to-r from-brand-400 to-purple-400 bg-clip-text text-transparent">without the fear.</span>
          </h1>
          <p className="mt-6 text-lg text-slate-400 max-w-2xl mx-auto">
            Real-time feature flagging and canary deployment platform. Target users,
            control rollouts, monitor health, and roll back instantly — live, over the wire.
          </p>
          <div className="mt-10 flex gap-4 justify-center">
            <Link to="/register" className="btn-primary !px-8 !py-3.5 !text-base">Start free</Link>
            <Link to="/docs" className="btn-ghost !px-8 !py-3.5 !text-base">Read the docs</Link>
          </div>
        </motion.div>

        <div className="mt-20 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.07 }}
              className="glass p-6 hover:border-brand-500/40 transition-colors"
            >
              <div className="text-3xl mb-3">{f.icon}</div>
              <h3 className="font-semibold text-white mb-1.5">{f.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{f.desc}</p>
            </motion.div>
          ))}
        </div>

        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="mt-20 glass-strong p-8 text-center">
          <h2 className="text-xl font-bold text-white mb-2">Built for production teams</h2>
          <p className="text-slate-400 text-sm max-w-xl mx-auto">
            JWT + RBAC, PostgreSQL persistence, Redis caching, Socket.IO live updates,
            sticky percentage rollouts, audit trails, and a full SDK evaluation API.
          </p>
          <code className="mt-4 inline-block font-mono text-xs bg-black/40 rounded-lg px-4 py-2 text-emerald-300">
            GET /api/v1/eval/flags/new-checkout?environment=PRODUCTION&userId=u_123
          </code>
        </motion.div>
      </main>

      <footer className="relative z-10 border-t border-white/[0.07] py-6 text-center text-xs text-slate-600">
        FeaturePulse — Final-year DevOps project · React · Node · PostgreSQL · Redis · Socket.IO
      </footer>
    </div>
  );
}
