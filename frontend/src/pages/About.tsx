import { PageHeader, GlassCard } from '../components/ui';

export default function About() {
  return (
    <div className="max-w-3xl">
      <PageHeader title="About FeaturePulse" subtitle="Real-time feature flagging & targeted canary deployment service" />
      <div className="space-y-5">
        <GlassCard>
          <h3 className="font-semibold text-white mb-2">What it is</h3>
          <p className="text-sm text-slate-400 leading-relaxed">
            FeaturePulse is a DevOps release-engineering platform that lets teams enable, disable, and
            gradually roll out features for specific users or percentages of traffic — in real time,
            without restarting services. It combines a management dashboard, a targeting engine,
            a canary deployment workflow, live analytics, and a complete audit trail.
          </p>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-3">Architecture</h3>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            {[
              ['Frontend', 'React 18 · TypeScript · Tailwind · Framer Motion · Recharts'],
              ['Backend', 'Node.js · Express · TypeScript · REST · Socket.IO'],
              ['Data', 'PostgreSQL · Prisma ORM · Redis (cache + pub/sub)'],
              ['Security', 'JWT auth · RBAC (Admin/Developer/Viewer) · API keys · rate limiting · helmet'],
              ['Delivery', 'Docker · docker-compose · Nginx · GitHub Actions · AWS-ready'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">{k}</p>
                <p className="text-slate-300">{v}</p>
              </div>
            ))}
          </div>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-2">How evaluation works</h3>
          <ol className="text-sm text-slate-400 space-y-2 list-decimal list-inside">
            <li>App calls <code className="font-mono text-xs text-emerald-300">/api/v1/eval/flags/&lt;key&gt;</code> with an API key.</li>
            <li>Backend loads the flag snapshot (Redis-cached, invalidated on change).</li>
            <li>Kill switch → disabled → targeting rules → sticky percentage bucket decides ON/OFF.</li>
            <li>Result is recorded as an exposure for analytics; changes broadcast over Socket.IO.</li>
          </ol>
        </GlassCard>
      </div>
    </div>
  );
}
