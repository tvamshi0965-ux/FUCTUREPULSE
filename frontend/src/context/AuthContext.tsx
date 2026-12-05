import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { disconnectSocket } from '../lib/socket';

export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'DEVOPS_ENGINEER' | 'DEVELOPER' | 'RELEASE_MANAGER' | 'VIEWER';
export type AdminRole = 'PLATFORM_ADMIN' | 'SECURITY_ADMIN' | 'DEVOPS_ADMIN' | 'SUPPORT_ADMIN' | 'READONLY_ADMIN';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  adminRole?: AdminRole | null;
  status?: string;
  orgId: string;
  emailVerified?: boolean;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: { email: string; password: string; name: string; orgName?: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('fp_token');
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get('/auth/me')
      .then((r) => setUser(r.data))
      .catch(() => {
        localStorage.removeItem('fp_token');
        localStorage.removeItem('fp_refresh');
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const r = await api.post('/auth/login', { email, password });
    localStorage.setItem('fp_token', r.data.token);
    if (r.data.refreshToken) localStorage.setItem('fp_refresh', r.data.refreshToken);
    setUser(r.data.user);
  };

  const register = async (data: { email: string; password: string; name: string; orgName?: string }) => {
    const r = await api.post('/auth/register', data);
    localStorage.setItem('fp_token', r.data.token);
    if (r.data.refreshToken) localStorage.setItem('fp_refresh', r.data.refreshToken);
    setUser(r.data.user);
  };

  const logout = async () => {
    const refreshToken = localStorage.getItem('fp_refresh');
    try {
      await api.post('/auth/logout', { refreshToken: refreshToken ?? undefined });
    } catch { /* best-effort */ }
    localStorage.removeItem('fp_token');
    localStorage.removeItem('fp_refresh');
    disconnectSocket();
    setUser(null);
    window.location.href = '/';
  };

  return <Ctx.Provider value={{ user, loading, login, register, logout }}>{children}</Ctx.Provider>;
}
