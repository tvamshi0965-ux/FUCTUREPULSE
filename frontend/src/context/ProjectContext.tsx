import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { Project } from '../types';
import { useAuth } from './AuthContext';

interface ProjectCtx {
  projects: Project[];
  selected: Project | null;
  setSelectedId: (id: string) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<ProjectCtx>(null as any);
export const useProject = () => useContext(Ctx);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedIdState] = useState<string | null>(localStorage.getItem('fp_project'));

  const refresh = async () => {
    if (!user) return;
    const r = await api.get('/projects');
    setProjects(r.data);
    if (r.data.length && !r.data.find((p: Project) => p.id === selectedId)) {
      setSelectedIdState(r.data[0].id);
      localStorage.setItem('fp_project', r.data[0].id);
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const setSelectedId = (id: string) => {
    setSelectedIdState(id);
    localStorage.setItem('fp_project', id);
  };

  const selected = projects.find((p) => p.id === selectedId) ?? projects[0] ?? null;
  return <Ctx.Provider value={{ projects, selected, setSelectedId, refresh }}>{children}</Ctx.Provider>;
}
