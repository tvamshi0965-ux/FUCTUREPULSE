import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, GlassCard, Badge, Spinner } from '../../components/ui';
import Modal from '../../components/admin/Modal';
import { toast } from '../../components/admin/Toast';

export default function AdminProfile() {
  const { user, logout } = useAuth();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [sessions, setSessions] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      const [u, s] = await Promise.all([
        api.get(`/v1/admin/users/${user?.id}`),
        api.get('/v1/admin/sessions'),
      ]);
      setDetail(u.data);
      setSessions(s.data.filter((x: any) => x.userId === user?.id));
      setLoading(false);
    })();
  }, [user?.id]);

  const changePw = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/password/change', { currentPassword: pw.current, newPassword: pw.next });
      toast('Password updated — all sessions revoked, please sign in again', 'success');
      setTimeout(logout, 1500);
    } catch (err: any) {
      toast(err.response?.data?.error ?? 'Failed', 'error');
    }
  };

  if (loading) return <Spinner />;

  return (
    <div>
      <PageHeader title="Admin Profile" subtitle="Your account, security, and active sessions." />
      <div className="grid lg:grid-cols-3 gap-5">
        <GlassCard className="text-center">
          <div className="h-20 w-20 mx-auto rounded-2xl bg-gradient-to-br from-red-500 to-rose-800 flex items-center justify-center text-3xl font-bold text-white shadow-lg shadow-red-600/30 mb-3">
            {user?.name?.[0]?.toUpperCase()}
          </div>
          <h3 className="font-bold text-white">{detail?.name}</h3>
          <p className="text-sm text-slate-500">{detail?.email}</p>
          <div className="flex justify-center gap-2 mt-3">
            <Badge tone="red">{detail?.adminRole ?? detail?.role}</Badge>
            <Badge tone={detail?.status === 'ACTIVE' ? 'green' : 'red'}>{detail?.status}</Badge>
          </div>
          <p className="text-xs text-slate-600 mt-3">Member since {new Date(detail?.createdAt).toLocaleDateString()}</p>
        </GlassCard>

        <GlassCard className="lg:col-span-2">
          <h3 className="font-semibold text-white mb-4">Account security</h3>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
              <p className="text-slate-500 text-xs mb-1">Email verified</p>
              <Badge tone={detail?.emailVerified ? 'green' : 'amber'}>{detail?.emailVerified ? 'verified' : 'unverified'}</Badge>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
              <p className="text-slate-500 text-xs mb-1">Last login</p>
              <p className="text-white">{detail?.lastLoginAt ? new Date(detail.lastLoginAt).toLocaleString() : '—'}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
              <p className="text-slate-500 text-xs mb-1">Active sessions</p>
              <p className="text-white">{sessions.length}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
              <p className="text-slate-500 text-xs mb-1">Flags owned</p>
              <p className="text-white">{detail?._count?.flags ?? 0}</p>
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button className="btn-ghost !text-xs" onClick={() => setShowPw(true)}>Change password</button>
            <button className="btn-danger !text-xs" onClick={logout}>Sign out everywhere</button>
          </div>
        </GlassCard>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <GlassCard>
          <h3 className="font-semibold text-white mb-3">Login history</h3>
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {(detail?.loginHistory ?? []).slice(0, 15).map((l: any) => (
              <div key={l.id} className="flex justify-between text-xs">
                <span className={l.success ? 'text-emerald-400' : 'text-red-400'}>{l.success ? '✓' : '✗'} {l.ip ?? '—'}</span>
                <span className="text-slate-600">{new Date(l.createdAt).toLocaleString()}</span>
              </div>
            ))}
            {(detail?.loginHistory ?? []).length === 0 && <p className="text-xs text-slate-600">No login history.</p>}
          </div>
        </GlassCard>
        <GlassCard>
          <h3 className="font-semibold text-white mb-3">Your active sessions</h3>
          <div className="space-y-1.5">
            {sessions.map((s) => (
              <div key={s.id} className="flex justify-between text-xs rounded-lg bg-white/[0.03] px-3 py-2">
                <span className="text-slate-300">Session {s.id.slice(0, 8)}…</span>
                <span className="text-slate-500">expires {new Date(s.expiresAt).toLocaleDateString()}</span>
              </div>
            ))}
            {sessions.length === 0 && <p className="text-xs text-slate-600">No active sessions found.</p>}
          </div>
        </GlassCard>
      </div>

      <Modal open={showPw} onClose={() => setShowPw(false)} title="Change password">
        <form onSubmit={changePw} className="space-y-3">
          <input className="input" type="password" placeholder="Current password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <input className="input" type="password" placeholder="New password (min 8)" required minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn-ghost" onClick={() => setShowPw(false)}>Cancel</button>
            <button className="btn-primary">Update</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
