import React from 'react';
import { AuthProvider, useAuth } from './AuthContext';
import Dashboard       from './pages/Dashboard';
import LoginPage       from './pages/LoginPage';
import ApplicantPortal from './pages/ApplicantPortal';

function AppInner() {
  const { user, loading } = useAuth();

  if (loading) return (
    <div style={{
      minHeight: '100vh', background: '#0a0c10',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: '#5a6480', fontFamily: 'Inter, sans-serif',
    }}>
      Loading…
    </div>
  );

  if (!user) return <LoginPage />;

  // Applicants go to the job portal, everyone else goes to the dashboard
  if (user.role === 'APPLICANT') return <ApplicantPortal user={user} />;

  return <Dashboard />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}
