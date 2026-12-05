import axios from 'axios';

export const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('fp_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Refresh-token rotation: on 401, try once to exchange the refresh token.
let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  const refreshToken = localStorage.getItem('fp_refresh');
  if (!refreshToken) return false;
  try {
    const r = await axios.post('/api/auth/refresh', { refreshToken });
    localStorage.setItem('fp_token', r.data.token);
    localStorage.setItem('fp_refresh', r.data.refreshToken);
    return true;
  } catch {
    return false;
  }
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const url: string = err.config?.url ?? '';
    if (err.response?.status === 401 && !url.includes('/auth/login') && !url.includes('/auth/refresh')) {
      refreshing = refreshing ?? tryRefresh();
      const ok = await refreshing;
      refreshing = null;
      if (ok) {
        err.config.headers.Authorization = `Bearer ${localStorage.getItem('fp_token')}`;
        return api.request(err.config);
      }
      localStorage.removeItem('fp_token');
      localStorage.removeItem('fp_refresh');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  },
);

export const API_BASE = import.meta.env.VITE_API_URL ?? '';
