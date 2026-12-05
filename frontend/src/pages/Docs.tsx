import { PageHeader, GlassCard } from '../components/ui';

const sections: [string, string][] = [
  ['Authentication', 'POST /api/auth/register · POST /api/auth/login · GET /api/auth/me · All dashboard routes require `Authorization: Bearer <jwt>`.'],
  ['Projects', 'GET/POST /api/projects · GET/PATCH/DELETE /api/projects/:id'],
  ['Feature flags', 'GET/POST /api/projects/:id/flags · GET/PATCH/DELETE /api/projects/:id/flags/:flagId'],
  ['Environment config', 'PUT /api/projects/:id/flags/:flagId/environments/:env — body: { enabled, rolloutPercentage, killSwitch?, scheduledAt? }'],
  ['Kill switch', 'POST /api/projects/:id/flags/:flagId/kill-switch — body: { environment, active }'],
  ['Targeting rules', 'GET/POST /api/projects/:id/flags/:flagId/targeting-rules · PATCH/DELETE .../targeting-rules/:ruleId — attributes: userId, country, role, plan, email, custom:<key>; operators: eq, neq, in, contains, exists'],
  ['Canary deployments', 'GET/POST /api/projects/:id/flags/:flagId/deployments — body: { environment, stagePercentage } · POST .../deployments/:depId/advance { stagePercentage } · POST .../rollback { reason? } · POST .../health { status }'],
  ['Evaluation (public)', 'GET /api/v1/eval/flags/:key?environment=&userId= · POST /api/v1/eval/batch · GET /api/v1/eval/all — header `X-API-Key: fp_...`'],
  ['Analytics', 'GET /api/projects/:id/analytics/overview · /exposures?days= · /flags · /deployments'],
  ['Audit logs', 'GET /api/projects/:id/audit-logs?action=&search=&page='],
  ['API keys', 'GET/POST /api/projects/:id/api-keys · DELETE /api/projects/:id/api-keys/:keyId'],
  ['Team', 'GET/POST /api/auth/users · PATCH /api/auth/users/:id (admin only)'],
  ['Real-time', 'Socket.IO at /socket.io — events: flag:changed, deployment:changed, audit:new (join rooms via project:join)'],
];

export default function Docs() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="Documentation" subtitle="REST API reference and integration guide." />
      <div className="space-y-4">
        {sections.map(([title, body]) => (
          <GlassCard key={title}>
            <h3 className="font-semibold text-white mb-1.5">{title}</h3>
            <p className="text-sm text-slate-400 font-mono leading-relaxed">{body}</p>
          </GlassCard>
        ))}
        <GlassCard>
          <h3 className="font-semibold text-white mb-2">SDK integration example (Node)</h3>
          <pre className="font-mono text-xs bg-black/40 rounded-xl p-4 overflow-x-auto text-emerald-300">{`const res = await fetch(
  'https://your-host/api/v1/eval/flags/new-checkout?environment=PRODUCTION&userId=' + userId,
  { headers: { 'X-API-Key': process.env.FEATUREPULSE_KEY } }
);
const { enabled } = await res.json();
if (enabled) showNewCheckout();`}</pre>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-2">Evaluation precedence</h3>
          <ol className="text-sm text-slate-400 space-y-1.5 list-decimal list-inside">
            <li>Kill switch active → <b>OFF</b></li>
            <li>Flag disabled for environment → <b>OFF</b></li>
            <li>Any enabled targeting rule matches → <b>ON</b></li>
            <li>Sticky bucket (sha256 of flag+env+userId) &lt; rolloutPercentage → <b>ON</b></li>
            <li>Otherwise → <b>OFF</b></li>
          </ol>
        </GlassCard>
      </div>
    </div>
  );
}
