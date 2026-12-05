import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PageHeader, GlassCard, Badge, Spinner, EmptyState } from '../components/ui';
import type { Role } from '../types';

interface Member { id: string; email: string; name: string; role: Role; createdAt: string }

const ROLES: { value: Role; label: string; desc: string }[] = [
  { value: 'SUPER_ADMIN', label: 'Super Admin', desc: 'Full platform control incl. admin grants' },
  { value: 'ADMIN', label: 'Org Admin', desc: 'Manage everything within the organization' },
  { value: 'DEVOPS_ENGINEER', label: 'DevOps Engineer', desc: 'Deployments, K8s, CI/CD, monitoring, incidents' },
  { value: 'DEVELOPER', label: 'Developer', desc: 'Flags, targeting, experiments' },
  { value: 'RELEASE_MANAGER', label: 'Release Manager', desc: 'Approve deployments, rollback, view all' },
  { value: 'VIEWER', label: 'Viewer', desc: 'Read-only access' },
];

export default function Team() {
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'DEVELOPER' as Role });
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role ?? '');
  const canGrantAdmin = user?.role === 'SUPER_ADMIN';
  const grantableRoles = ROLES.filter((r) => canGrantAdmin || !['SUPER_ADMIN', 'ADMIN'].includes(r.value));

  const load = async () => {
    const r = await api.get('/auth/users');
    setMembers(r.data);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/auth/users', form);
    setShowInvite(false);
    setForm({ name: '', email: '', password: '', role: 'DEVELOPER' });
    load();
  };

  const setRole = async (id: string, role: Role) => {
    await api.patch(`/auth/users/${id}`, { role });
    load();
  };

  const roleTone = (r: Role) =>
    r === 'SUPER_ADMIN' ? 'red' : r === 'ADMIN' ? 'purple' : r === 'DEVOPS_ENGINEER' ? 'amber' : r === 'DEVELOPER' ? 'blue' : r === 'RELEASE_MANAGER' ? 'green' : 'slate';
  const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

  return (
    <div>
      <PageHeader
        title="Team Management"
        subtitle="Six roles with capability-based permissions: flags, deployments, approvals, K8s, CI/CD, and read-only access."
        actions={isAdmin && <button className="btn-primary" onClick={() => setShowInvite(!showInvite)}>+ Invite member</button>}
      />

      {showInvite && (
        <GlassCard className="mb-6">
          <form onSubmit={invite} className="grid sm:grid-cols-2 gap-4">
            <input className="input" placeholder="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="input" type="email" placeholder="Email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <input className="input" type="password" placeholder="Temporary password (min 8)" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {grantableRoles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <div className="sm:col-span-2 flex gap-2">
              <button className="btn-primary">Invite</button>
              <button type="button" className="btn-ghost" onClick={() => setShowInvite(false)}>Cancel</button>
            </div>
          </form>
        </GlassCard>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        {ROLES.map((r) => (
          <GlassCard key={r.value} className="!p-3">
            <Badge tone={roleTone(r.value) as any}>{r.label}</Badge>
            <p className="text-[11px] text-slate-500 mt-2 leading-snug">{r.desc}</p>
          </GlassCard>
        ))}
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {loading ? <Spinner /> : members.length === 0 ? <EmptyState title="No members" /> : (
          <table className="table-base">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th>{isAdmin && <th />}</tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="font-medium text-white">{m.name} {m.id === user?.id && <span className="text-xs text-slate-500">(you)</span>}</td>
                  <td className="text-slate-400">{m.email}</td>
                  <td><Badge tone={roleTone(m.role) as any}>{roleLabel(m.role)}</Badge></td>
                  <td className="text-xs text-slate-500">{new Date(m.createdAt).toLocaleDateString()}</td>
                  {isAdmin && (
                    <td>
                      {m.id !== user?.id && (
                        <select className="input !w-auto !py-1 !px-2 !text-xs" value={m.role} onChange={(e) => setRole(m.id, e.target.value as Role)}>
                          {grantableRoles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>
    </div>
  );
}
