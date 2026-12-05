import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', orgName: '', email: '', password: '' });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') await login(form.email, form.password);
      else await register({ email: form.email, password: form.password, name: form.name, orgName: form.orgName || undefined });
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.response?.data?.error ?? 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 relative">
      <div className="aurora" />
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md relative z-10"
      >
        <div className="text-center mb-8">
          <Link to="/" className="inline-flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 flex items-center justify-center font-bold text-white text-lg">⚡</div>
            <span className="font-bold text-white text-xl">FeaturePulse</span>
          </Link>
          <h1 className="mt-6 text-2xl font-bold text-white">
            {mode === 'login' ? 'Welcome back' : 'Create your workspace'}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {mode === 'login' ? 'Sign in to manage your feature flags' : 'First user becomes the org admin'}
          </p>
        </div>

        <form onSubmit={submit} className="glass-strong p-7 space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Full name</label>
                <input className="input mt-1.5" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ada Lovelace" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Organization <span className="normal-case text-slate-600">(optional)</span></label>
                <input className="input mt-1.5" value={form.orgName} onChange={(e) => setForm({ ...form, orgName: e.target.value })} placeholder="Acme Corp" />
              </div>
            </>
          )}
          <div>
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Email</label>
            <input className="input mt-1.5" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Password</label>
            <input className="input mt-1.5" type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" />
          </div>
          {error && <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</p>}
          <button className="btn-primary w-full !py-3" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <p className="text-center text-sm text-slate-500">
            {mode === 'login' ? (
              <>No account? <Link to="/register" className="text-brand-400 hover:underline">Register</Link></>
            ) : (
              <>Have an account? <Link to="/login" className="text-brand-400 hover:underline">Sign in</Link></>
            )}
          </p>
        </form>
      </motion.div>
    </div>
  );
}
