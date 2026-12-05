import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { ProjectProvider, useProject as useProjectCtx } from './context/ProjectContext';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Projects from './pages/Projects';
import Flags from './pages/Flags';
import FlagForm from './pages/FlagForm';
import FlagDetail from './pages/FlagDetail';
import Analytics from './pages/Analytics';
import AuditLogs from './pages/AuditLogs';
import Team from './pages/Team';
import ApiKeys from './pages/ApiKeys';
import Settings from './pages/Settings';
import About from './pages/About';
import Docs from './pages/Docs';
import Experiments from './pages/Experiments';
import RiskAnalysis from './pages/RiskAnalysis';
import Kubernetes from './pages/Kubernetes';
import Pipelines from './pages/Pipelines';
import Monitoring from './pages/Monitoring';
import Incidents from './pages/Incidents';
import Notifications from './pages/Notifications';
import Deployments from './pages/Deployments';
import Rollback from './pages/Rollback';
import ResetPassword from './pages/ResetPassword';
import AdminLayout from './pages/admin/AdminLayout';
import AdminOverview from './pages/admin/AdminOverview';
import AdminUsers from './pages/admin/AdminUsers';
import AdminOrgs from './pages/admin/AdminOrgs';
import AdminProjects from './pages/admin/AdminProjects';
import AdminFlags from './pages/admin/AdminFlags';
import AdminDeployments from './pages/admin/AdminDeployments';
import AdminAI from './pages/admin/AdminAI';
import AdminK8s from './pages/admin/AdminK8s';
import AdminCICD from './pages/admin/AdminCICD';
import AdminSecurity from './pages/admin/AdminSecurity';
import AdminAudit from './pages/admin/AdminAudit';
import AdminSettings from './pages/admin/AdminSettings';
import AdminAnalytics from './pages/admin/AdminAnalytics';
import AdminActivity from './pages/admin/AdminActivity';
import AdminRollback from './pages/admin/AdminRollback';
import AdminExperiments from './pages/admin/AdminExperiments';
import AdminRoles from './pages/admin/AdminRoles';
import AdminNotifications from './pages/admin/AdminNotifications';
import AdminMonitoring from './pages/admin/AdminMonitoring';
import AdminProfile from './pages/admin/AdminProfile';

function FlagsRedirect() {
  const { selected } = useProjectCtx();
  if (!selected) return <Navigate to="/projects" replace />;
  return <Navigate to={`/projects/${selected.id}/flags`} replace />;
}

function Protected({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <ProjectProvider>{children}</ProjectProvider>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Auth mode="login" />} />
      <Route path="/register" element={<Auth mode="register" />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/flags" element={<FlagsRedirect />} />
        <Route path="/deployments" element={<Deployments />} />
        <Route path="/rollback" element={<Rollback />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:projectId/flags" element={<Flags />} />
        <Route path="/projects/:projectId/flags/new" element={<FlagForm />} />
        <Route path="/projects/:projectId/flags/:flagId" element={<FlagDetail />} />
        <Route path="/projects/:projectId/flags/:flagId/edit" element={<FlagForm />} />
        <Route path="/experiments" element={<Experiments />} />
        <Route path="/risk" element={<RiskAnalysis />} />
        <Route path="/kubernetes" element={<Kubernetes />} />
        <Route path="/pipelines" element={<Pipelines />} />
        <Route path="/monitoring" element={<Monitoring />} />
        <Route path="/incidents" element={<Incidents />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/audit-logs" element={<AuditLogs />} />
        <Route path="/api-keys" element={<ApiKeys />} />
        <Route path="/projects/:projectId/analytics" element={<Analytics />} />
        <Route path="/projects/:projectId/audit-logs" element={<AuditLogs />} />
        <Route path="/projects/:projectId/api-keys" element={<ApiKeys />} />
        <Route path="/team" element={<Team />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/docs" element={<Docs />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
      <Route
        path="/admin"
        element={
          <Protected>
            <AdminLayout />
          </Protected>
        }
      >
        <Route index element={<AdminOverview />} />
        <Route path="analytics" element={<AdminAnalytics />} />
        <Route path="activity" element={<AdminActivity />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="organizations" element={<AdminOrgs />} />
        <Route path="projects" element={<AdminProjects />} />
        <Route path="flags" element={<AdminFlags />} />
        <Route path="deployments" element={<AdminDeployments />} />
        <Route path="rollback" element={<AdminRollback />} />
        <Route path="ai" element={<AdminAI />} />
        <Route path="experiments" element={<AdminExperiments />} />
        <Route path="kubernetes" element={<AdminK8s />} />
        <Route path="cicd" element={<AdminCICD />} />
        <Route path="monitoring" element={<AdminMonitoring />} />
        <Route path="security" element={<AdminSecurity />} />
        <Route path="roles" element={<AdminRoles />} />
        <Route path="audit" element={<AdminAudit />} />
        <Route path="notifications" element={<AdminNotifications />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="profile" element={<AdminProfile />} />
      </Route>
    </Routes>
  );
}
