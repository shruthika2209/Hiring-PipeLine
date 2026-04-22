import React, { useState, useEffect, useCallback } from 'react';
import {
  getJobs, createJob, getJobPipeline, getJobAnalytics,
  exitApplication, forcePromote, forceAccept, forceReject,
  setPriority, bulkImport, addNote, getNotes,
  updateStage, updateJobStatus,
} from '../api';
import { useAuth } from '../AuthContext';

const POLL_MS = 10_000;

const STAGES = ['APPLIED','PHONE_SCREEN','TECHNICAL','FINAL_ROUND','OFFER','ACCEPTED'];
const STAGE_COLORS = {
  APPLIED:      '#6366f1',
  PHONE_SCREEN: '#3b82f6',
  TECHNICAL:    '#f97316',
  FINAL_ROUND:  '#a855f7',
  OFFER:        '#22c55e',
  ACCEPTED:     '#10b981',
};

// ─── Small helpers ────────────────────────────────────────────────────────────
function StageBadge({ stage }) {
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
      padding: '2px 7px', borderRadius: 4,
      background: (STAGE_COLORS[stage] || '#6366f1') + '22',
      color: STAGE_COLORS[stage] || '#6366f1',
      border: `1px solid ${STAGE_COLORS[stage] || '#6366f1'}44`,
    }}>
      {stage?.replace(/_/g, ' ')}
    </span>
  );
}

function JobStatusBadge({ status }) {
  const c = status === 'OPEN' ? '#22c55e' : status === 'PAUSED' ? '#f97316' : '#ef4444';
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 4,
      background: c + '22', color: c, border: `1px solid ${c}44`,
    }}>{status}</span>
  );
}

// ─── Notes Modal ─────────────────────────────────────────────────────────────
function NotesModal({ appId, candidateName, onClose }) {
  const [notes, setNotes]   = useState([]);
  const [text, setText]     = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getNotes(appId).then(setNotes).catch(() => {});
  }, [appId]);

  async function handleAdd() {
    if (!text.trim()) return;
    setSaving(true);
    try {
      const note = await addNote(appId, { note_text: text.trim(), author_name: 'Recruiter' });
      setNotes(n => [...n, note]);
      setText('');
    } finally { setSaving(false); }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
    }}>
      <div style={{
        background: 'var(--bg2)', border: '1px solid var(--border)',
        borderRadius: 12, padding: 28, width: 480, maxHeight: '80vh',
        display: 'flex', flexDirection: 'column', gap: 16,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Notes — {candidateName}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {notes.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 13 }}>No notes yet.</p>}
          {notes.map(n => (
            <div key={n.id} style={{ background: 'var(--bg3)', borderRadius: 8, padding: '10px 14px', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)' }}>{n.author_name}</span>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>{new Date(n.created_at).toLocaleString()}</span>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.5 }}>{n.note_text}</p>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleAdd()}
            placeholder="Add a note…"
            style={{
              flex: 1, background: 'var(--bg3)', border: '1px solid var(--border)',
              borderRadius: 6, padding: '8px 12px', color: 'var(--text)', fontSize: 13,
            }}
          />
          <button
            onClick={handleAdd} disabled={saving || !text.trim()}
            style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 13, cursor: 'pointer' }}>
            {saving ? '…' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Analytics Modal ──────────────────────────────────────────────────────────
function AnalyticsModal({ jobId, jobTitle, onClose }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    getJobAnalytics(jobId).then(setData).catch(() => {});
  }, [jobId]);

  const stat = (label, val, color = 'var(--text)') => (
    <div style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 18px', textAlign: 'center' }}>
      <div style={{ fontSize: 26, fontWeight: 800, color, fontFamily: 'monospace' }}>{val ?? '—'}</div>
      <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 3 }}>{label}</div>
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: 28, width: 560 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Analytics — {jobTitle}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        {!data ? <p style={{ color: 'var(--muted)' }}>Loading…</p> : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10, marginBottom: 14 }}>
              {stat('Total',     data.total_applications)}
              {stat('Active',    data.active,    '#22c55e')}
              {stat('Accepted',  data.accepted,  '#10b981')}
              {stat('Waitlisted',data.waitlisted,'#6366f1')}
              {stat('Rejected',  data.rejected,  '#ef4444')}
              {stat('Withdrawn', data.withdrawn, '#f97316')}
              {stat('Decayed',   data.decayed,   '#eab308')}
              {stat('Avg Wait',  data.avg_wait_hours != null ? `${data.avg_wait_hours}h` : '—')}
            </div>
            <div style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 16px' }}>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>Dropoff rate: </span>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#f97316' }}>{data.dropoff_rate_pct ?? 0}%</span>
            </div>
            {data.stage_breakdown?.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>STAGE BREAKDOWN</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {data.stage_breakdown.map(s => (
                    <div key={s.stage} style={{ background: (STAGE_COLORS[s.stage]||'#6366f1')+'22', border: `1px solid ${STAGE_COLORS[s.stage]||'#6366f1'}44`, borderRadius: 6, padding: '5px 12px', fontSize: 12 }}>
                      <span style={{ color: STAGE_COLORS[s.stage]||'#6366f1', fontWeight: 700 }}>{s.stage.replace(/_/g,' ')}</span>
                      <span style={{ color: 'var(--text)', marginLeft: 6 }}>{s.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─── Bulk Import Modal ────────────────────────────────────────────────────────
function BulkModal({ jobId, onClose, onRefresh }) {
  const [text, setText]       = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);

  async function handleImport() {
    const lines = text.trim().split('\n').filter(Boolean);
    const candidates = lines.map(l => {
      const [email, ...rest] = l.split(',');
      return { email: email.trim(), name: rest.join(',').trim() || email.trim() };
    });
    setLoading(true);
    try {
      const res = await bulkImport(jobId, candidates);
      setResults(res.results);
      onRefresh();
    } catch (e) { alert(e.message); }
    finally { setLoading(false); }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: 28, width: 480 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Bulk Import Candidates</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        {!results ? (
          <>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>One per line: <code>email,Full Name</code></p>
            <textarea
              value={text} onChange={e => setText(e.target.value)}
              rows={6} placeholder="alice@example.com,Alice Smith&#10;bob@example.com,Bob Jones"
              style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 12px', color: 'var(--text)', fontSize: 13, resize: 'vertical' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
              <button onClick={onClose} style={{ background: 'var(--bg3)', color: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 16px', fontSize: 13, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleImport} disabled={loading || !text.trim()} style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 13, cursor: 'pointer' }}>
                {loading ? 'Importing…' : 'Import'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p style={{ fontSize: 13, color: 'var(--text)', marginBottom: 12 }}>Imported {results.length} candidates.</p>
            <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {results.map((r, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '6px 10px', background: 'var(--bg3)', borderRadius: 6 }}>
                  <span style={{ color: 'var(--text)' }}>{r.email}</span>
                  <span style={{ color: r.status === 'ACTIVE' ? '#22c55e' : r.status === 'WAITLIST' ? '#6366f1' : '#ef4444', fontWeight: 700 }}>{r.status}</span>
                </div>
              ))}
            </div>
            <button onClick={onClose} style={{ marginTop: 14, background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 20px', fontSize: 13, cursor: 'pointer' }}>Done</button>
          </>
        )}
      </div>
    </div>
  );
}

// ─── New Job Modal ────────────────────────────────────────────────────────────
function NewJobModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ title: '', description: '', active_capacity: 2, decay_window_hours: 48 });
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const job = await createJob(form);
      onCreated(job);
      onClose();
    } catch (e) { alert(e.message); }
    finally { setSaving(false); }
  }

  const field = (label, key, type = 'text', extra = {}) => (
    <div style={{ marginBottom: 14 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 5 }}>{label}</label>
      <input
        type={type} value={form[key]} {...extra}
        onChange={e => setForm(f => ({ ...f, [key]: type === 'number' ? Number(e.target.value) : e.target.value }))}
        style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 12px', color: 'var(--text)', fontSize: 13 }}
      />
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: 28, width: 440 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Create New Job</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        {field('Job Title', 'title')}
        {field('Description (optional)', 'description')}
        {field('Active Capacity', 'active_capacity', 'number', { min: 1 })}
        {field('Decay Window (hours)', 'decay_window_hours', 'number', { min: 1 })}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button onClick={onClose} style={{ background: 'var(--bg3)', color: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 16px', fontSize: 13, cursor: 'pointer' }}>Cancel</button>
          <button onClick={handleCreate} disabled={saving || !form.title.trim()} style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 13, cursor: 'pointer' }}>
            {saving ? 'Creating…' : 'Create Job'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────
export default function Dashboard() {
  const { user, logout } = useAuth();
  const [jobs, setJobs]             = useState([]);
  const [pipelines, setPipelines]   = useState({});
  const [openPipelines, setOpen]    = useState({});
  const [acting, setActing]         = useState(null);
  const [showBulk, setShowBulk]     = useState(null);
  const [showAnalytics, setShowAnalytics] = useState(null);
  const [showNotes, setShowNotes]   = useState(null);
  const [showNewJob, setShowNewJob] = useState(false);

  const isAdmin     = user?.role === 'ADMIN';
  const isRecruiter = user?.role === 'ADMIN' || user?.role === 'RECRUITER';

  const loadJobs = useCallback(async () => {
    try {
      const data = await getJobs();
      setJobs(data.jobs || data);
    } catch (e) { console.error(e); }
  }, []);

  const loadPipeline = useCallback(async (jobId) => {
    try {
      const data = await getJobPipeline(jobId);
      setPipelines(p => ({ ...p, [jobId]: data }));
    } catch (e) { console.error(e); }
  }, []);

  useEffect(() => { loadJobs(); }, [loadJobs]);

  useEffect(() => {
    const ids = Object.keys(openPipelines).filter(id => openPipelines[id]);
    if (!ids.length) return;
    ids.forEach(loadPipeline);
    const t = setInterval(() => ids.forEach(loadPipeline), POLL_MS);
    return () => clearInterval(t);
  }, [openPipelines, loadPipeline]);

  async function action(fn, key) {
    setActing(key);
    try { await fn(); Object.keys(openPipelines).filter(id => openPipelines[id]).forEach(loadPipeline); }
    catch (e) { alert(e.message); }
    finally { setActing(null); }
  }

  async function handleStatusChange(jobId, status) {
    try {
      await updateJobStatus(jobId, status);
      loadJobs();
    } catch (e) { alert(e.message); }
  }

  async function handleStageChange(appId, stage, jobId) {
    try {
      await updateStage(appId, stage);
      loadPipeline(jobId);
    } catch (e) { alert(e.message); }
  }

  const btn = (label, onClick, color = '#1e2535', textColor = 'var(--text)', disabled = false) => (
    <button onClick={onClick} disabled={disabled}
      style={{ background: color, color: textColor, border: `1px solid ${color}`, borderRadius: 5, padding: '5px 12px', fontSize: 11, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1 }}>
      {label}
    </button>
  );

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)', fontFamily: 'Inter, sans-serif' }}>
      {/* Navbar */}
      <nav style={{ background: 'var(--bg2)', borderBottom: '1px solid var(--border)', padding: '0 32px', height: 52, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 700, color: 'var(--accent)', fontSize: 16 }}>○ HirePipeline</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>{user?.name}</span>
          <span style={{ fontSize: 10, fontWeight: 700, background: isAdmin ? '#22c55e22' : '#6366f122', color: isAdmin ? '#22c55e' : '#6366f1', border: `1px solid ${isAdmin ? '#22c55e44' : '#6366f144'}`, padding: '2px 8px', borderRadius: 4 }}>
            {user?.role}
          </span>
          <button onClick={logout} style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--muted)', borderRadius: 5, padding: '4px 12px', fontSize: 12, cursor: 'pointer' }}>Sign Out</button>
        </div>
      </nav>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '36px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 32 }}>
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 4 }}>Hiring Dashboard</h1>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>Auto-refreshes every 10s</p>
          </div>
          {isRecruiter && (
            <button onClick={() => setShowNewJob(true)}
              style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 20px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
              + New Job
            </button>
          )}
        </div>

        {jobs.length === 0 && (
          <div style={{ textAlign: 'center', padding: 60, color: 'var(--muted)' }}>
            <p style={{ fontSize: 16 }}>No jobs yet.</p>
            {isRecruiter && <p style={{ fontSize: 13, marginTop: 8 }}>Click "+ New Job" to get started.</p>}
          </div>
        )}

        {jobs.map(job => {
          const pipeline = pipelines[job.id];
          const isOpen   = openPipelines[job.id];

          return (
            <div key={job.id} style={{ background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12, padding: 24, marginBottom: 20 }}>
              {/* Job Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                    <h2 style={{ fontSize: 17, fontWeight: 700 }}>{job.title}</h2>
                    <JobStatusBadge status={job.status} />
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Capacity {job.active_capacity} · Active {job.active_count ?? 0} · Waitlist {job.waitlist_count ?? 0} · Accepted {job.accepted_count ?? 0}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button onClick={() => { const l = window.location.origin+"/portal"; navigator.clipboard.writeText(l); alert("Portal link copied!\n\n"+l); }} style={{ background: "#0d1a3a", color: "#60a5fa", border: "1px solid #60a5fa44", borderRadius: 5, padding: "6px 14px", fontSize: 12, cursor: "pointer" }}>🔗 Share Portal</button>
                  <button onClick={() => setShowAnalytics({ id: job.id, title: job.title })}
                    style={{ background: 'var(--bg3)', color: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 5, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
                    Analytics
                  </button>
                  {isRecruiter && (
                    <button onClick={() => { setShowBulk(job.id); }}
                      style={{ background: 'var(--bg3)', color: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 5, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
                      Bulk Import
                    </button>
                  )}
                  {isAdmin && job.status === 'OPEN' && (
                    <button onClick={() => handleStatusChange(job.id, 'PAUSED')}
                      style={{ background: '#2a1800', color: '#f97316', border: '1px solid #f9731644', borderRadius: 5, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
                      Pause
                    </button>
                  )}
                  {isAdmin && job.status === 'PAUSED' && (
                    <button onClick={() => handleStatusChange(job.id, 'OPEN')}
                      style={{ background: '#0d2d1a', color: '#22c55e', border: '1px solid #22c55e44', borderRadius: 5, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
                      Reopen
                    </button>
                  )}
                  {isAdmin && job.status !== 'CLOSED' && (
                    <button onClick={() => { if (window.confirm('Close this job permanently?')) handleStatusChange(job.id, 'CLOSED'); }}
                      style={{ background: '#2a0a0a', color: '#ef4444', border: '1px solid #ef444444', borderRadius: 5, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
                      Close Job
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const next = !isOpen;
                      setOpen(o => ({ ...o, [job.id]: next }));
                      if (next) loadPipeline(job.id);
                    }}
                    style={{ background: isOpen ? 'var(--accent)' : 'var(--bg3)', color: isOpen ? '#fff' : 'var(--text)', border: '1px solid var(--border)', borderRadius: 5, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
                    {isOpen ? 'Hide Pipeline ▲' : 'View Pipeline ▼'}
                  </button>
                </div>
              </div>

              {/* Pipeline */}
              {isOpen && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 20 }}>
                  {/* Active */}
                  <div>
                    <div style={{ fontWeight: 600, marginBottom: 10, color: '#22c55e', fontSize: 13 }}>
                      Active ({pipeline?.active?.length ?? 0}/{job.active_capacity})
                    </div>
                    {(!pipeline?.active?.length) && <p style={{ fontSize: 12, color: 'var(--muted)' }}>No active candidates</p>}
                    {pipeline?.active?.map(a => (
                      <div key={a.id} style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', marginBottom: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 2 }}>{a.candidate_name}</div>
                            <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'monospace', marginBottom: 6 }}>{a.candidate_email}</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <StageBadge stage={a.stage} />
                              {!a.ack_deadline && <span style={{ fontSize: 10, color: '#22c55e' }}>✓ Acknowledged</span>}
                              {a.ack_deadline && <span style={{ fontSize: 10, color: '#f97316' }}>⏳ Awaiting ack</span>}
                              {a.decay_penalty > 0 && <span style={{ fontSize: 10, color: '#f97316' }}>{a.decay_penalty}x decayed</span>}
                            </div>
                            {/* Stage selector */}
                            {isRecruiter && (
                              <select
                                value={a.stage}
                                onChange={e => handleStageChange(a.id, e.target.value, job.id)}
                                style={{ marginTop: 8, background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 4, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
                              >
                                {STAGES.map(s => <option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}
                              </select>
                            )}
                          </div>
                          {isRecruiter && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginLeft: 10 }}>
                              {btn('Notes', () => setShowNotes({ id: a.id, name: a.candidate_name }), '#1e2535', 'var(--accent)')}
                              {btn('✓ Accept', () => action(() => forceAccept(a.id).then(() => loadPipeline(job.id)), `acc${a.id}`), '#0d2d1a', '#22c55e', acting === `acc${a.id}`)}
                              {btn('Reject', () => action(() => forceReject(a.id).then(() => loadPipeline(job.id)), `rej${a.id}`), '#2a0a0a', '#ef4444', acting === `rej${a.id}`)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Waitlist */}
                  <div>
                    <div style={{ fontWeight: 600, marginBottom: 10, color: '#6366f1', fontSize: 13 }}>
                      Waitlist ({pipeline?.waitlist_total ?? pipeline?.waitlist?.length ?? 0})
                    </div>
                    {(!pipeline?.waitlist?.length) && <p style={{ fontSize: 12, color: 'var(--muted)' }}>Waitlist empty</p>}
                    {pipeline?.waitlist?.map((a, i) => (
                      <div key={a.id} style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                            <span style={{ fontWeight: 700, color: 'var(--muted)', fontSize: 12 }}>#{a.queue_position}</span>
                            <span style={{ fontWeight: 600, fontSize: 13 }}>{a.candidate_name}</span>
                            {a.decay_penalty > 0 && <span style={{ fontSize: 10, color: '#f97316' }}>{a.decay_penalty}x decayed</span>}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'monospace' }}>{a.candidate_email}</div>
                        </div>
                        {isRecruiter && (
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {btn('Notes', () => setShowNotes({ id: a.id, name: a.candidate_name }), '#1e2535', 'var(--accent)')}
                            {i !== 0 && btn('↑ Priority', () => action(() => setPriority(a.id).then(() => loadPipeline(job.id)), `p${a.id}`), '#1a1a3b', '#6366f1', acting === `p${a.id}`)}
                            {isAdmin && btn('Promote', () => action(() => forcePromote(a.id).then(() => loadPipeline(job.id)), `fp${a.id}`), '#0d2d1a', '#22c55e', acting === `fp${a.id}`)}
                            {btn('Reject', () => action(() => forceReject(a.id).then(() => loadPipeline(job.id)), `fr${a.id}`), '#2a0a0a', '#ef4444', acting === `fr${a.id}`)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Modals */}
      {showNewJob    && <NewJobModal onClose={() => setShowNewJob(false)} onCreated={() => loadJobs()} />}
      {showBulk      && <BulkModal jobId={showBulk} onClose={() => setShowBulk(null)} onRefresh={() => { loadJobs(); loadPipeline(showBulk); }} />}
      {showAnalytics && <AnalyticsModal jobId={showAnalytics.id} jobTitle={showAnalytics.title} onClose={() => setShowAnalytics(null)} />}
      {showNotes     && <NotesModal appId={showNotes.id} candidateName={showNotes.name} onClose={() => setShowNotes(null)} />}
    </div>
  );
}
