import React, { useState } from 'react';
import { useAuth } from '../AuthContext';

export default function LoginPage() {
  const { login, register } = useAuth();
  const [mode, setMode]       = useState('login');
  const [form, setForm]       = useState({ email: '', password: '', name: '', role: 'APPLICANT' });
  const [error, setError]     = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit() {
    setError(''); setLoading(true);
    try {
      if (mode === 'login') {
        await login(form.email, form.password);
      } else {
        await register(form);
      }
      // Routing is handled by App.js based on user.role
    } catch (e) {
      setError(e.data?.error || e.message || 'Something went wrong');
    } finally { setLoading(false); }
  }

  const isApplicant = form.role === 'APPLICANT';

  const field = (placeholder, key, type = 'text') => (
    <input
      type={type} placeholder={placeholder} value={form[key]}
      onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
      onKeyDown={e => e.key === 'Enter' && handleSubmit()}
      style={{
        width: '100%', background: '#10141c', border: '1px solid #1e2535',
        borderRadius: 8, padding: '12px 16px', color: '#c9d1e0', fontSize: 14,
        outline: 'none', boxSizing: 'border-box',
      }}
    />
  );

  return (
    <div style={{
      minHeight: '100vh', background: '#0a0c10',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: 'Inter, sans-serif',
    }}>
      <div style={{
        background: '#10141c', border: '1px solid #1e2535',
        borderRadius: 16, padding: 40, width: 400,
      }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#6366f1', marginBottom: 6 }}>○ HirePipeline</div>
          <p style={{ fontSize: 13, color: '#5a6480' }}>
            {mode === 'login' ? 'Sign in to your account' : 'Create a new account'}
          </p>
        </div>

        {/* Role picker (register only) — shown first so user picks intent */}
        {mode === 'register' && (
          <div style={{ marginBottom: 16 }}>
            <p style={{ fontSize: 11, color: '#5a6480', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              I am a…
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[
                { value: 'APPLICANT', label: '🙋 Job Applicant',  desc: 'Browse & apply to jobs' },
                { value: 'RECRUITER', label: '🧑‍💼 Recruiter',      desc: 'Manage hiring pipeline' },
                { value: 'ADMIN',     label: '⚙️ Admin',           desc: 'Full system access' },
                { value: 'VIEWER',    label: '👁 Viewer',          desc: 'Read-only access' },
              ].map(r => (
                <div key={r.value}
                  onClick={() => setForm(f => ({ ...f, role: r.value }))}
                  style={{
                    padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                    border: `2px solid ${form.role === r.value ? '#6366f1' : '#1e2535'}`,
                    background: form.role === r.value ? '#6366f111' : 'transparent',
                    transition: 'all 0.15s',
                  }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: form.role === r.value ? '#a5b4fc' : '#c9d1e0' }}>{r.label}</div>
                  <div style={{ fontSize: 11, color: '#5a6480', marginTop: 2 }}>{r.desc}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {mode === 'register' && field('Full Name', 'name')}
          {field('Email address', 'email', 'email')}
          {field('Password', 'password', 'password')}

          {error && (
            <p style={{ color: '#ef4444', fontSize: 13, textAlign: 'center', margin: 0 }}>{error}</p>
          )}

          <button
            onClick={handleSubmit} disabled={loading}
            style={{
              background: isApplicant ? '#16a34a' : '#6366f1',
              color: '#fff', border: 'none', borderRadius: 8,
              padding: '12px', fontSize: 14, fontWeight: 700,
              cursor: 'pointer', marginTop: 4, transition: 'background 0.2s',
            }}>
            {loading ? '…' : mode === 'login' ? 'Sign In' : `Register as ${form.role.charAt(0) + form.role.slice(1).toLowerCase()}`}
          </button>
        </div>

        <p style={{ textAlign: 'center', fontSize: 13, color: '#5a6480', marginTop: 20, marginBottom: 0 }}>
          {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
          <span
            onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
            style={{ color: '#6366f1', cursor: 'pointer', fontWeight: 600 }}>
            {mode === 'login' ? 'Register' : 'Sign in'}
          </span>
        </p>
      </div>
    </div>
  );
}
