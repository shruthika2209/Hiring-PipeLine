import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../AuthContext';
import { getJobs, applyForJob, getAppStatus, getAppEvents, acknowledge, exitApplication } from '../api';

const POLL_MS = 10_000;
const API_BASE = 'http://localhost:4000';

// ─── helpers ──────────────────────────────────────────────────────────────────
async function reqPublic(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || body.message || `HTTP ${res.status}`);
  }
  return res.json();
}

const ackApp  = (appId) => reqPublic(`/applications/${appId}/acknowledge`, { method: 'POST' });
const exitApp = (appId, reason) => reqPublic(`/applications/${appId}/exit`, { method: 'POST', body: JSON.stringify({ reason }) });

const STATUS_COLOR = {
  ACTIVE: '#22c55e', WAITLIST: '#6366f1', REJECTED: '#ef4444',
  WITHDRAWN: '#94a3b8', ACCEPTED: '#10b981', DECAYED: '#f97316',
};

function Badge({ label, color = '#94a3b8' }) {
  return (
    <span style={{
      fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 5,
      background: color + '22', color, border: `1px solid ${color}44`,
      textTransform: 'uppercase', letterSpacing: '0.05em',
    }}>{label}</span>
  );
}

// ─── Job Board ─────────────────────────────────────────────────────────────────
function JobBoard({ user, onApply, onTrack }) {
  const [jobs, setJobs]     = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getJobs({ limit: 50 })
      .then(d => setJobs((d.jobs || d).filter(j => j.status === 'OPEN')))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <div style={{ marginBottom: 36 }}>
        <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 6, letterSpacing: '-0.02em' }}>
          👋 Welcome, {user.name}
        </h1>
        <p style={{ color: '#64748b', fontSize: 14 }}>Browse open positions and apply below.</p>
      </div>

      {loading && <p style={{ color: '#64748b' }}>Loading jobs…</p>}

      {!loading && jobs.length === 0 && (
        <div style={{
          background: '#0d1117', border: '1px solid #1e2535', borderRadius: 14,
          padding: 48, textAlign: 'center',
        }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>📭</div>
          <p style={{ color: '#64748b' }}>No open positions right now. Check back soon!</p>
        </div>
      )}

      {jobs.map(job => {
        const hasSlot = (job.active_count ?? 0) < job.active_capacity;
        return (
          <div key={job.id} style={{
            background: '#0d1117', border: '1px solid #1e2535', borderRadius: 14,
            padding: 24, marginBottom: 14, transition: 'border-color 0.2s',
          }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#6366f144'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#1e2535'}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>{job.title}</h2>
                  <Badge label={hasSlot ? 'Slot Available' : 'Waitlist'} color={hasSlot ? '#22c55e' : '#6366f1'} />
                </div>
                {job.description && (
                  <p style={{ color: '#64748b', fontSize: 13, marginBottom: 10, lineHeight: 1.6 }}>{job.description}</p>
                )}
                <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                  <span style={{ color: '#64748b', fontSize: 13 }}>
                    <span style={{ color: '#22c55e', fontWeight: 600 }}>{job.active_count ?? 0}</span> / {job.active_capacity} active slots
                  </span>
                  <span style={{ color: '#64748b', fontSize: 13 }}>
                    <span style={{ color: '#6366f1', fontWeight: 600 }}>{job.waitlist_count ?? 0}</span> in waitlist
                  </span>
                </div>
              </div>
              <button
                onClick={() => onApply(job)}
                style={{
                  background: '#6366f1', color: '#fff', border: 'none',
                  borderRadius: 8, padding: '9px 20px', fontSize: 13,
                  fontWeight: 600, cursor: 'pointer',
                }}>
                Apply Now →
              </button>
            </div>
          </div>
        );
      })}

      <div style={{ borderTop: '1px solid #1e2535', marginTop: 28, paddingTop: 24, textAlign: 'center' }}>
        <p style={{ color: '#64748b', fontSize: 13, marginBottom: 10 }}>Already applied? Track your application.</p>
        <button onClick={onTrack} style={{
          background: 'transparent', color: '#94a3b8', border: '1px solid #1e2535',
          borderRadius: 8, padding: '9px 20px', fontSize: 13, cursor: 'pointer',
        }}>
          Track My Application
        </button>
      </div>
    </div>
  );
}

// ─── Apply Form ───────────────────────────────────────────────────────────────
function ApplyForm({ job, user, onSuccess, onBack }) {
  const [form, setForm] = useState({
    candidate_name:  user?.name  || '',
    candidate_email: user?.email || '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  const submit = async () => {
    if (!form.candidate_name.trim() || !form.candidate_email.trim()) {
      return setError('Both fields are required.');
    }
    setLoading(true); setError('');
    try {
      const res = await applyForJob(job.id, form);
      onSuccess(res, job);
    } catch (e) {
      setError(e.message);
    } finally { setLoading(false); }
  };

  const inputStyle = {
    width: '100%', background: '#0d1117', border: '1px solid #1e2535',
    borderRadius: 8, padding: '10px 14px', color: '#e2e8f0', fontSize: 14,
    outline: 'none', boxSizing: 'border-box',
  };

  return (
    <div>
      <button onClick={onBack} style={{
        background: 'transparent', color: '#94a3b8', border: '1px solid #1e2535',
        borderRadius: 8, padding: '7px 14px', fontSize: 13, cursor: 'pointer', marginBottom: 28,
      }}>← Back to Jobs</button>

      <div style={{ marginBottom: 28 }}>
        <Badge label="Applying for" color="#6366f1" />
        <h1 style={{ fontSize: 24, fontWeight: 800, marginTop: 10, marginBottom: 4 }}>{job.title}</h1>
        <p style={{ color: '#64748b', fontSize: 13 }}>
          {(job.active_count ?? 0) < job.active_capacity
            ? '🟢 An active slot is available — you\'ll be placed immediately!'
            : `🕐 ${job.waitlist_count ?? 0} people ahead — you'll join the waitlist.`}
        </p>
      </div>

      <div style={{ background: '#0d1117', border: '1px solid #1e2535', borderRadius: 14, padding: 24 }}>
        {error && (
          <div style={{
            background: '#3b1a1a', border: '1px solid #6b2c2c', borderRadius: 8,
            padding: '10px 14px', marginBottom: 16, color: '#ef4444', fontSize: 13,
          }}>{error}</div>
        )}
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12, color: '#64748b', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Full Name</label>
          <input style={inputStyle} value={form.candidate_name}
            onChange={e => setForm(f => ({ ...f, candidate_name: e.target.value }))}
            placeholder="Your full name" />
        </div>
        <div style={{ marginBottom: 24 }}>
          <label style={{ display: 'block', fontSize: 12, color: '#64748b', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Email Address</label>
          <input style={inputStyle} type="email" value={form.candidate_email}
            onChange={e => setForm(f => ({ ...f, candidate_email: e.target.value }))}
            placeholder="your@email.com"
            onKeyDown={e => e.key === 'Enter' && submit()} />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={submit} disabled={loading} style={{
            background: '#6366f1', color: '#fff', border: 'none', borderRadius: 8,
            padding: '10px 24px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
            opacity: loading ? 0.7 : 1,
          }}>{loading ? 'Submitting…' : 'Submit Application'}</button>
          <button onClick={onBack} style={{
            background: 'transparent', color: '#94a3b8', border: '1px solid #1e2535',
            borderRadius: 8, padding: '10px 20px', fontSize: 14, cursor: 'pointer',
          }}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ─── Success Screen ───────────────────────────────────────────────────────────
function SuccessScreen({ result, job, onTrack, onBackToJobs }) {
  const isActive = result.status === 'ACTIVE';
  return (
    <div style={{ maxWidth: 520, margin: '0 auto' }}>
      <div style={{
        background: '#0d1117', border: '1px solid #1e2535', borderRadius: 14,
        padding: '48px 36px', textAlign: 'center',
      }}>
        <div style={{ fontSize: 52, marginBottom: 16 }}>{isActive ? '🚀' : '🕐'}</div>
        <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Application Submitted!</h2>
        <p style={{ color: '#64748b', marginBottom: 24, lineHeight: 1.6 }}>
          {isActive
            ? `You've been placed in an active slot for `
            : `You're #${result.queue_position} in the waitlist for `}
          <strong style={{ color: '#e2e8f0' }}>{job.title}</strong>.
        </p>

        <div style={{
          background: '#060810', border: '1px solid #1e2535', borderRadius: 10,
          padding: '14px 18px', marginBottom: 28, textAlign: 'left',
        }}>
          <p style={{ fontSize: 11, color: '#64748b', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Application ID — Save this!
          </p>
          <p style={{ fontFamily: 'monospace', fontSize: 12, color: '#a5b4fc', wordBreak: 'break-all', margin: 0 }}>
            {result.application_id}
          </p>
          <button
            onClick={() => navigator.clipboard.writeText(result.application_id)}
            style={{
              background: 'transparent', color: '#64748b', border: '1px solid #1e2535',
              borderRadius: 6, padding: '5px 12px', fontSize: 12, cursor: 'pointer', marginTop: 10,
            }}>Copy ID</button>
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => onTrack(result.application_id)} style={{
            background: '#6366f1', color: '#fff', border: 'none',
            borderRadius: 8, padding: '10px 22px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
          }}>Track My Application</button>
          <button onClick={onBackToJobs} style={{
            background: 'transparent', color: '#94a3b8', border: '1px solid #1e2535',
            borderRadius: 8, padding: '10px 20px', fontSize: 14, cursor: 'pointer',
          }}>Back to Jobs</button>
        </div>
      </div>
    </div>
  );
}

// ─── Application Tracker ──────────────────────────────────────────────────────
function ApplicationTracker({ initialAppId, onBack }) {
  const [input, setInput]   = useState(initialAppId || '');
  const [appId, setAppId]   = useState(initialAppId || '');
  const [data, setData]     = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(!!initialAppId);
  const [acting, setActing] = useState('');

  const load = useCallback(async (id) => {
    try {
      const [status, evs] = await Promise.all([
        getAppStatus(id),
        getAppEvents(id),
      ]);
      setData(status); setEvents(evs); setError('');
    } catch (e) { setError(e.message); setData(null); }
  }, []);

  useEffect(() => {
    if (initialAppId) load(initialAppId).finally(() => setLoading(false));
  }, [initialAppId, load]);

  useEffect(() => {
    if (!appId || !data) return;
    if (['REJECTED', 'WITHDRAWN', 'ACCEPTED'].includes(data.status)) return;
    const t = setInterval(() => load(appId), POLL_MS);
    return () => clearInterval(t);
  }, [appId, data, load]);

  const lookup = async () => {
    const id = input.trim(); if (!id) return;
    setLoading(true); setAppId(id);
    await load(id);
    setLoading(false);
  };

  const doAck = async () => {
    setActing('ack');
    try { await ackApp(appId); await load(appId); }
    catch (e) { alert(e.message); }
    finally { setActing(''); }
  };

  const doWithdraw = async () => {
    if (!window.confirm('Withdraw your application?')) return;
    setActing('withdraw');
    try { await exitApp(appId, 'WITHDRAWN'); await load(appId); }
    catch (e) { alert(e.message); }
    finally { setActing(''); }
  };

  const eventIcons = {
    APPLIED: '📋', MOVED_TO_WAITLIST: '🕐', PROMOTED_TO_ACTIVE: '🚀',
    ACKNOWLEDGED: '✅', DECAYED: '⏳', REJECTED: '❌', WITHDRAWN: '🚪',
    FORCE_PROMOTED: '⚡', FORCE_REJECTED: '🛑', PRIORITY_SET: '⭐', STAGE_UPDATED: '📊',
  };

  const inputStyle = {
    background: '#0d1117', border: '1px solid #1e2535', borderRadius: 8,
    padding: '10px 14px', color: '#e2e8f0', fontSize: 14, outline: 'none',
    fontFamily: 'monospace', flex: 1,
  };

  return (
    <div>
      <button onClick={onBack} style={{
        background: 'transparent', color: '#94a3b8', border: '1px solid #1e2535',
        borderRadius: 8, padding: '7px 14px', fontSize: 13, cursor: 'pointer', marginBottom: 28,
      }}>← Back to Jobs</button>

      <h1 style={{ fontSize: 24, fontWeight: 800, marginBottom: 6 }}>Track Application</h1>
      <p style={{ color: '#64748b', fontSize: 13, marginBottom: 24 }}>Enter the Application ID you received after applying.</p>

      <div style={{ display: 'flex', gap: 10, marginBottom: 28 }}>
        <input style={inputStyle} value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Paste your Application ID…"
          onKeyDown={e => e.key === 'Enter' && lookup()} />
        <button onClick={lookup} disabled={loading} style={{
          background: '#6366f1', color: '#fff', border: 'none', borderRadius: 8,
          padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
          opacity: loading ? 0.7 : 1, whiteSpace: 'nowrap',
        }}>{loading ? '…' : 'Look Up'}</button>
      </div>

      {error && (
        <div style={{
          background: '#3b1a1a', border: '1px solid #6b2c2c', borderRadius: 8,
          padding: '12px 16px', color: '#ef4444', fontSize: 13, marginBottom: 16,
        }}>{error}</div>
      )}

      {data && (
        <div style={{ background: '#0d1117', border: '1px solid #1e2535', borderRadius: 14, padding: 24 }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>{data.candidate_name}</h2>
              <p style={{ fontFamily: 'monospace', color: '#64748b', fontSize: 12, margin: 0 }}>{data.candidate_email}</p>
            </div>
            <Badge label={data.status} color={STATUS_COLOR[data.status] || '#94a3b8'} />
          </div>

          {/* Stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px,1fr))', gap: 10, marginBottom: 20 }}>
            {data.status === 'WAITLIST' && (
              <div style={{ background: '#060810', border: '1px solid #1e2535', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div style={{ fontSize: 26, fontWeight: 800, color: '#6366f1' }}>#{data.queue_position}</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>Queue Position</div>
              </div>
            )}
            {data.status === 'ACTIVE' && (
              <div style={{ background: '#060810', border: '1px solid #1e2535', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div style={{ fontSize: 22 }}>{data.ack_deadline ? '⏳' : '✅'}</div>
                <div style={{ fontSize: 11, color: data.ack_deadline ? '#f97316' : '#22c55e', marginTop: 3, fontWeight: 600 }}>
                  {data.ack_deadline ? 'Needs Acknowledgement' : 'Acknowledged'}
                </div>
              </div>
            )}
            <div style={{ background: '#060810', border: '1px solid #1e2535', borderRadius: 10, padding: 14, textAlign: 'center' }}>
              <div style={{ fontSize: 12, color: '#64748b' }}>Stage</div>
              <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4, color: '#a5b4fc' }}>{data.stage?.replace(/_/g, ' ')}</div>
            </div>
            <div style={{ background: '#060810', border: '1px solid #1e2535', borderRadius: 10, padding: 14, textAlign: 'center' }}>
              <div style={{ fontSize: 12, color: '#64748b' }}>Applied</div>
              <div style={{ fontSize: 12, fontWeight: 600, marginTop: 4 }}>{new Date(data.applied_at).toLocaleDateString()}</div>
            </div>
          </div>

          {/* Messages */}
          {data.status === 'WAITLIST' && (
            <div style={{ background: '#0d0d2b', border: '1px solid #2d2b6b', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: 13, lineHeight: 1.6 }}>
              You're in the queue and will be promoted automatically when a slot opens.
              {data.queue_position <= 3 && <strong style={{ color: '#22c55e', display: 'block', marginTop: 4 }}>🔥 You're near the front — stay ready!</strong>}
            </div>
          )}
          {data.status === 'ACTIVE' && data.ack_deadline && (
            <div style={{ background: '#1a1200', border: '1px solid #5c3d00', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: 13, lineHeight: 1.6 }}>
              ⚠️ You've been promoted! Acknowledge before <strong>{new Date(data.ack_deadline).toLocaleString()}</strong> or you'll be moved back in the queue.
            </div>
          )}
          {data.status === 'ACCEPTED' && (
            <div style={{ background: '#0a2a1a', border: '1px solid #166534', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: 13 }}>
              🎉 Congratulations! Your application has been accepted.
            </div>
          )}
          {data.status === 'REJECTED' && (
            <div style={{ background: '#1a0a0a', border: '1px solid #6b2c2c', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: 13 }}>
              Your application was not selected at this time. Thank you for your interest.
            </div>
          )}

          {/* Actions */}
          {!['REJECTED', 'WITHDRAWN', 'ACCEPTED'].includes(data.status) && (
            <div style={{ display: 'flex', gap: 10, marginBottom: 24, flexWrap: 'wrap' }}>
              {data.status === 'ACTIVE' && data.ack_deadline && (
                <button onClick={doAck} disabled={acting === 'ack'} style={{
                  background: '#16a34a', color: '#fff', border: 'none', borderRadius: 8,
                  padding: '10px 20px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  opacity: acting === 'ack' ? 0.7 : 1,
                }}>{acting === 'ack' ? 'Acknowledging…' : '✓ Acknowledge My Slot'}</button>
              )}
              <button onClick={doWithdraw} disabled={acting === 'withdraw'} style={{
                background: 'transparent', color: '#ef4444', border: '1px solid #6b2c2c',
                borderRadius: 8, padding: '10px 20px', fontSize: 13, cursor: 'pointer',
                marginLeft: 'auto', opacity: acting === 'withdraw' ? 0.7 : 1,
              }}>{acting === 'withdraw' ? 'Withdrawing…' : 'Withdraw Application'}</button>
            </div>
          )}

          {/* Timeline */}
          {events.length > 0 && (
            <>
              <div style={{ borderTop: '1px solid #1e2535', margin: '20px 0' }} />
              <h3 style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 14, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Application History
              </h3>
              {[...events].reverse().map((e, i) => (
                <div key={i} style={{
                  display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 0',
                  borderBottom: i < events.length - 1 ? '1px solid #1e2535' : 'none',
                }}>
                  <span style={{ fontSize: 16, minWidth: 24 }}>{eventIcons[e.event_type] || '•'}</span>
                  <div style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{e.event_type.replace(/_/g, ' ')}</div>
                  <div style={{ color: '#64748b', fontSize: 11, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                    {new Date(e.occurred_at).toLocaleString()}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Portal ──────────────────────────────────────────────────────────────
export default function ApplicantPortal({ user }) {
  const { logout } = useAuth();
  const [view, setView]       = useState('jobs');
  const [selectedJob, setJob] = useState(null);
  const [result, setResult]   = useState(null);
  const [trackId, setTrackId] = useState('');

  const goApply = (job) => { setJob(job); setView('apply'); };
  const goTrack = (id = '') => { setTrackId(id); setView('track'); };
  const goJobs  = () => { setView('jobs'); setJob(null); setResult(null); };
  const onSuccess = (res, job) => { setResult(res); setJob(job); setView('success'); };

  return (
    <div style={{ minHeight: '100vh', background: '#04050a', color: '#e2e8f0', fontFamily: 'Inter, sans-serif' }}>
      {/* Navbar */}
      <nav style={{
        background: 'rgba(10,12,20,0.95)', borderBottom: '1px solid #1e2535',
        padding: '0 32px', height: 56, display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 100,
        backdropFilter: 'blur(12px)',
      }}>
        <span onClick={goJobs} style={{ fontWeight: 800, fontSize: 18, color: '#6366f1', cursor: 'pointer' }}>
          ○ HirePipeline
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontSize: 13, color: '#64748b' }}>{user?.name}</span>
          <span style={{
            fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 4,
            background: '#22c55e22', color: '#22c55e', border: '1px solid #22c55e44',
          }}>APPLICANT</span>
          <button onClick={() => goTrack()} style={{
            background: 'transparent', color: '#94a3b8', border: '1px solid #1e2535',
            borderRadius: 6, padding: '5px 14px', fontSize: 12, cursor: 'pointer',
          }}>Track Application</button>
          <button onClick={logout} style={{
            background: 'transparent', color: '#64748b', border: '1px solid #1e2535',
            borderRadius: 6, padding: '5px 14px', fontSize: 12, cursor: 'pointer',
          }}>Sign Out</button>
        </div>
      </nav>

      <div style={{ maxWidth: 860, margin: '0 auto', padding: '48px 24px' }}>
        {view === 'jobs'    && <JobBoard user={user} onApply={goApply} onTrack={() => goTrack()} />}
        {view === 'apply'   && <ApplyForm job={selectedJob} user={user} onSuccess={onSuccess} onBack={goJobs} />}
        {view === 'success' && <SuccessScreen result={result} job={selectedJob} onTrack={goTrack} onBackToJobs={goJobs} />}
        {view === 'track'   && <ApplicationTracker initialAppId={trackId} onBack={goJobs} />}
      </div>
    </div>
  );
}
