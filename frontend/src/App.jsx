import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { CssBaseline, ThemeProvider, Box, CircularProgress } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { AuthProvider, useAuth } from './auth';
import { lightTheme, darkTheme } from './theme';
import LoginPage from './pages/LoginPage';
import StudentApp from './pages/StudentApp';
import AccountActivity from './pages/AccountActivity';
import AdminDashboard from './pages/AdminDashboard';
import CrewTasks from './pages/CrewTasks';
import AppLayout from './components/AppLayout';
import PwaPrompt from './components/PwaPrompt';

function RequireRole({ role, children }) {
  const { user, loading, refresh } = useAuth();
  // re-validate the session when the page is restored from the back/forward
  // cache after logout — otherwise a stale user would still render.
  useEffect(() => {
    const onPageShow = (e) => {
      if (e.persisted) refresh();   // BFCache restore: re-check auth with the server
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [refresh]);

  if (loading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="80vh">
        <CircularProgress />
      </Box>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) {
    const home = { owner: '/admin/dashboard', crew: '/crew/faults', student: '/student/status' }[user.role] || '/login';
    return <Navigate to={home} replace />;
  }
  return children;
}

export default function App() {
  const [dark, setDark] = useState(
    () => localStorage.getItem('ukm-dark') === '1'
  );
  const theme = useMemo(() => (dark ? darkTheme : lightTheme), [dark]);
  const toggleDark = () => {
    setDark((d) => {
      localStorage.setItem('ukm-dark', d ? '0' : '1');
      return !d;
    });
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <BrowserRouter>
          <PwaPrompt />
          <Routes>
            <Route path="/login" element={<LoginGate />} />
            <Route path="/student/status" element={
              <RequireRole role="student">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <StudentApp initialTab="board" />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/student/history" element={
              <RequireRole role="student">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <StudentApp initialTab="history" />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/student/vouchers" element={
              <RequireRole role="student">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <StudentApp initialTab="vouchers" />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/student/report" element={
              <RequireRole role="student">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <StudentApp initialTab="report" />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/student/account" element={
              <RequireRole role="student">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <AccountActivity />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/admin/dashboard" element={
              <RequireRole role="owner">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <AdminDashboard />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/crew/faults" element={
              <RequireRole role="crew">
                <AppLayout dark={dark} onToggleDark={toggleDark}>
                  <CrewTasks />
                </AppLayout>
              </RequireRole>
            } />
            <Route path="/" element={<RootRedirect />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

function LoginGate() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return null;
  // already logged in? go straight to the role home
  if (user) {
    const home = { owner: '/admin/dashboard', crew: '/crew/faults', student: '/student/status' }[user.role] || '/login';
    return <Navigate to={home} replace />;
  }
  // "You have been logged out" message carried by the logout navigation
  return <LoginPage flash={location.state?.message} />;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return (
    <Box display="flex" justifyContent="center" alignItems="center" minHeight="80vh">
      <CircularProgress />
    </Box>
  );
  if (!user) return <Navigate to="/login" replace />;
  const home = { owner: '/admin/dashboard', crew: '/crew/faults', student: '/student/status' }[user.role] || '/login';
  return <Navigate to={home} replace />;
}
