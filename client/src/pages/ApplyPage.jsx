import React, { useState } from 'react';
import { applyToJob } from '../api';

export default function ApplyPage({ params, navigate }) {
  const { jobId, jobTitle } = params;
  const [form, setForm] = useState({ candidate_email: '', candidate_name: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!form.candidate_email || !form.candidate_name) {
      return setError('Both fields are required.');
    }
    setLoading(true);
    setError('');
    try {
      const res = await applyToJob(jobId, form);
      setResult(res);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  if (result) {
    return (
      <div style={{ maxWidth: 480 }}>
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>
            {result.status === 'ACTIVE' ? '🚀' : '🕐'}
          </div>
          <h2 style={{ fontSize: 20, marginBottom: 8 }}>Application Submitted!</h2>
          <p className="muted" style={{ marginBottom: 16 }}>
            {result.status === 'ACTIVE'
              ? "You've been placed in an active slot. Check your status and acknowledge your slot."
              : `You're #${result.queue_position} in the waitlist. You'll be promoted automatically.`}
          </p>
          <div style={{ background: 'var(--bg3)', borderRadius: 8, padding: '10px 14px',
                        marginBottom: 20, fontSize: 12 }}>
            <div className="muted">Application ID (save this)</div>
            <div className="mono" style={{ marginTop: 4, wordBreak: 'break-all' }}>
              {result.application_id}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button
              onClick={() => navigate('applicant', { appId: result.application_id })}
              style={{ background: 'var(--accent)', color: '#fff' }}>
              Track My Application
            </button>
            <button onClick={() => navigate('dashboard')}
                    style={{ background: 'var(--bg3)', color: 'var(--muted)',
                             border: '1px solid var(--border)' }}>
              Back to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 480 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Apply</h1>
      <p className="muted" style={{ marginBottom: 24, fontSize: 13 }}>
        {jobTitle || 'Job Opening'}
      </p>

      {error && (
        <div style={{ background: '#3b1a1a', border: '1px solid #6b2c2c', borderRadius: 8,
                      padding: '10px 14px', marginBottom: 14, color: 'var(--red)', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="card">
        <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>
          Full Name
        </label>
        <input
          value={form.candidate_name}
          onChange={e => setForm(f => ({ ...f, candidate_name: e.target.value }))}
          placeholder="Alice Smith"
          style={{ marginBottom: 14 }}
        />
        <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>
          Email Address
        </label>
        <input
          type="email"
          value={form.candidate_email}
          onChange={e => setForm(f => ({ ...f, candidate_email: e.target.value }))}
          placeholder="alice@example.com"
          style={{ marginBottom: 20 }}
          onKeyDown={e => e.key === 'Enter' && submit()}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={submit} disabled={loading}
                  style={{ background: 'var(--accent)', color: '#fff', padding: '8px 22px' }}>
            {loading ? 'Submitting…' : 'Submit Application'}
          </button>
          <button onClick={() => navigate('dashboard')}
                  style={{ background: 'var(--bg3)', color: 'var(--muted)', border: '1px solid var(--border)' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
