import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { GlassCard } from '../components/ui';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(''); setMsg('');
    try {
      if (token) {
        await api.post('/auth/password/reset', { token, password });
        setDone(true);
      } else {
        await api.post('/auth/password/forgot', { email });
        setMsg('If the account exists, a reset link was sent. Check the API logs in dev mode.');
      }
    } catch (e2: any) {
      setErr(e2.response?.data?.error ?? 'Request failed');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="aurora" />
      <GlassCard className="w-full max-w-md relative z-10">
        <h1 className="text-xl font-bold text-white mb-1">{token ? 'Set new password' : 'Reset password'}</h1>
        <p className="text-sm text-slate-400 mb-5">
          {token ? 'Choose a new password for your account.' : 'Enter your email and we\'ll send a reset link.'}
        </p>
        {done ? (
          <div className="text-center space-y-3">
            <p className="text-emerald-400 text-sm">Password updated. All sessions were revoked.</p>
            <Link to="/login" className="btn-primary inline-block">Sign in</Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {!token && <input className="input" type="email" placeholder="Email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
            {token && <input className="input" type="password" placeholder="New password (min 8)" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />}
            {msg && <p className="text-xs text-emerald-400">{msg}</p>}
            {err && <p className="text-xs text-red-400">{err}</p>}
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Working…' : token ? 'Update password' : 'Send reset link'}</button>
          </form>
        )}
        <p className="text-xs text-slate-500 mt-4 text-center"><Link to="/login" className="text-brand-400 hover:underline">Back to sign in</Link></p>
      </GlassCard>
    </div>
  );
}
