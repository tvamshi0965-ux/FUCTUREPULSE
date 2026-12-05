import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../../components/ui';

const GROUPS = ['admin:', 'admin:users', 'admin:orgs', 'admin:projects', 'admin:flags', 'admin:deployments', 'admin:ai', 'admin:k8s', 'admin:cicd', 'admin:monitoring', 'admin:security', 'admin:audit', 'admin:settings', 'admin:sessions', 'admin:notifications', 'admin:overview'];

export default function AdminRoles() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/v1/admin/roles').then((r) => { setData(r.data); setLoading(false); });
  }, []);

  if (loading) return <Spinner />;

  const grouped = (perms: string[]) => {
    const map: Record<string, string[]> = {};
    for (const p of perms) {
      const cat = p.split(':').slice(0, 2).join(':');
      (map[cat] = map[cat] ?? []).push(p.split(':').pop()!);
    }
    return map;
  };

  return (
    <div>
      <PageHeader title="Roles & Permissions" subtitle="Platform admin roles and their capability matrix. SUPER_ADMIN bypasses all checks." />
      <div className="grid lg:grid-cols-2 gap-5">
        {data.roles.map((r: any) => {
          const groups = grouped(r.permissions);
          return (
            <GlassCard key={r.role}>
              <div className="flex items-center justify-between mb-1">
                <h3 className="font-bold text-white">{r.role.replace(/_/g, ' ')}</h3>
                <Badge tone={r.role === 'PLATFORM_ADMIN' ? 'red' : r.role === 'READONLY_ADMIN' ? 'slate' : 'blue'}>{r.permissions.length} perms</Badge>
              </div>
              <p className="text-xs text-slate-500 mb-4">{r.role === 'PLATFORM_ADMIN' ? 'Full platform control' : r.role === 'SECURITY_ADMIN' ? 'Security, audit, sessions, user safety' : r.role === 'DEVOPS_ADMIN' ? 'Deployments, flags, k8s, CI/CD' : r.role === 'SUPPORT_ADMIN' ? 'Read-mostly tenant support' : 'Read-only access'}</p>
              <div className="space-y-2">
                {Object.entries(groups).map(([cat, perms]) => (
                  <div key={cat} className="flex items-start gap-2 text-xs">
                    <span className="font-mono text-slate-500 w-36 shrink-0 pt-0.5">{cat}</span>
                    <div className="flex flex-wrap gap-1">
                      {perms.map((p) => <span key={p} className="px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-400 font-mono">{p}</span>)}
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          );
        })}
      </div>
      <GlassCard className="mt-5">
        <h3 className="font-semibold text-white mb-3">Permission catalog</h3>
        <div className="flex flex-wrap gap-1.5">
          {data.permissionCatalog.map((p: string) => <code key={p} className="text-[11px] px-2 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-slate-400">{p}</code>)}
        </div>
        <p className="text-xs text-slate-600 mt-4">Roles are assigned per-user via Admin → Users → Admin role. Changes revoke active sessions and take effect on next token refresh.</p>
      </GlassCard>
    </div>
  );
}
