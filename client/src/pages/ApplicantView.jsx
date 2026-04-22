import React, { useState, useEffect, useCallback } from 'react';
import { getStatus, getEvents, acknowledge, exitApplication } from '../api';

const POLL_MS = 10_000;

function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{status}</span>;
}

function EventTimeline({ appId }) {
  const [events, setEvents] = useState([]);
  useEffect(() => {
    getEvents(appId).then(setEvents).catch(() => {});
  }, [appId]);

  const icons = {
    APPLIED:            '📋',
    MOVED_TO_WAITLIST:  '🕐',
    PROMOTED_TO_ACTIVE: '🚀',
    ACKNOWLEDGED:       '✅',
    DECAYED:            '⏳',
    REJECTED:           '❌',
    WITHDRAWN:          '🚪',
    FORCE_PROMOTED:     '⚡',
    FORCE_REJECTED:     '🛑',
    PRIORITY_SET:       '⭐',
  };

  return (
    <div style={{ marginTop: 24 }}>
      <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--muted)' }}>
        Event History
      </h3>
      {events.length === 0 && <p className="muted">No events yet.</p>}
      {[...events].reverse().map((e, i) => (
        <div key={i} style={{
          display: 'flex', gap: 12, alignItems: 'flex-start',
          padding: '8px 0', borderBottom: '1px solid var(--border)',
        }}>
          <span style={{ fontSize: 16, minWidth: 22 }}>{icons[e.event_type] || '•'}</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{e.event_type}</div>
            {Object.keys(e.metadata || {}).length > 0 && (
              <div className="muted mono" style={{ fontSize: 11 }}>
                {JSON.stringify(e.metadata)}
              </div>
            )}
          </div>
          <div className="muted mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
            {new Date(e.occurred_at).toLocaleString()}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ApplicantView() {
  const [appId, setAppId] = useState('');
  const [input, setInput] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState('');

  const load = useCallback(async (id) => {
    if (!id) return;
    try {
      const res = await getStatus(id);
      setData(res);
      setError('');
    } catch (e) {
      setError(e.message);
      setData(null);
    }
  }, []);

  const lookup = async () => {
    const id = input.trim();
    if (!id) return;
    setLoading(true);
    await load(id);
    setAppId(id);
    setLoading(false);
  };

  // Auto-poll once we have a live application
  useEffect(() => {
    if (!appId || !data) return;
    if (['REJECTED', 'WITHDRAWN'].includes(data?.status)) return; // terminal
    const t = setInterval(() => load(appId), POLL_MS);
    return () => clearInterval(t);
  }, [appId, data, load]);

  const doAck = async () => {
    setActing('ack');
    try { await acknowledge(appId); await load(appId); }
    catch (e) { alert(e.message); }
    finally { setActing(''); }
  };

  const doWithdraw = async () => {
    if (!window.confirm('Are you sure you want to withdraw?')) return;
    setActing('withdraw');
    try { await exitApplication(appId, 'WITHDRAWN'); await load(appId); }
    catch (e) { alert(e.message); }
    finally { setActing(''); }
  };

  const isTerminal = data && ['REJECTED', 'WITHDRAWN'].includes(data.status);
  const positionColor = data?.queue_position
    ? data.queue_position <= 3 ? 'var(--green)' : 'var(--accent2)'
    : 'var(--text)';

  return (
    <div style={{ maxWidth: 640 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Track Your Application</h1>
      <p className="muted" style={{ marginBottom: 24, fontSize: 13 }}>
        Enter the Application ID you received when you applied.
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Application UUID"
          onKeyDown={e => e.key === 'Enter' && lookup()}
          style={{ flex: 1, fontFamily: 'monospace' }}
        />
        <button onClick={lookup} disabled={loading}
                style={{ background: 'var(--accent)', color: '#fff', padding: '7px 20px' }}>
          {loading ? '…' : 'Look Up'}
        </button>
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'var(--red)', color: 'var(--red)' }}>
          {error}
        </div>
      )}

      {data && (
        <div className="card">
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 17 }}>{data.candidate_name}</div>
              <div className="muted mono">{data.candidate_email}</div>
            </div>
            <StatusBadge status={data.status} />
          </div>

          {/* Status details */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
            {data.status === 'WAITLIST' && (
              <div className="card" style={{ background: 'var(--bg3)', textAlign: 'center' }}>
                <div style={{ fontSize: 32, fontWeight: 700, color: positionColor }}>
                  #{data.queue_position}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>Queue Position</div>
              </div>
            )}

            {data.status === 'ACTIVE' && data.ack_deadline && (
              <div className="card" style={{ background: 'var(--bg3)', textAlign: 'center' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--amber)' }}>
                  Acknowledge by
                </div>
                <div style={{ fontSize: 12, marginTop: 4 }}>
                  {new Date(data.ack_deadline).toLocaleString()}
                </div>
              </div>
            )}

            {data.status === 'ACTIVE' && !data.ack_deadline && (
              <div className="card" style={{ background: 'var(--bg3)', textAlign: 'center' }}>
                <div style={{ fontSize: 22 }}>✅</div>
                <div style={{ fontSize: 12, color: 'var(--green)', marginTop: 4 }}>Acknowledged</div>
              </div>
            )}

            {data.decay_penalty > 0 && (
              <div className="card" style={{ background: 'var(--bg3)', textAlign: 'center' }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: '#fb923c' }}>
                  {data.decay_penalty}×
                </div>
                <div className="muted" style={{ fontSize: 12 }}>Decay Penalties</div>
              </div>
            )}

            <div className="card" style={{ background: 'var(--bg3)', textAlign: 'center' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Applied</div>
              <div style={{ fontSize: 12, marginTop: 2 }}>
                {new Date(data.applied_at).toLocaleDateString()}
              </div>
            </div>
          </div>

          {/* Status-specific messaging */}
          {data.status === 'WAITLIST' && (
            <div style={{ background: '#1a1830', border: '1px solid #3b2d6b',
                          borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13 }}>
              You're in the queue. You'll be automatically promoted when a slot opens.
              {data.queue_position <= 3 && (
                <strong style={{ color: 'var(--green)', display: 'block', marginTop: 4 }}>
                  You're near the front — stay ready!
                </strong>
              )}
            </div>
          )}

          {data.status === 'ACTIVE' && data.ack_deadline && (
            <div style={{ background: '#1a1500', border: '1px solid #5c4a00',
                          borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13 }}>
              ⚠️ You've been promoted! Please acknowledge to confirm your slot before the deadline,
              or you'll be moved back in the queue.
            </div>
          )}

          {data.status === 'REJECTED' && (
            <div style={{ background: '#3b1a1a', border: '1px solid #6b2c2c',
                          borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13 }}>
              Your application was not selected. Thank you for your interest.
            </div>
          )}

          {/* Actions */}
          {!isTerminal && (
            <div style={{ display: 'flex', gap: 8 }}>
              {data.status === 'ACTIVE' && data.ack_deadline && (
                <button onClick={doAck} disabled={acting === 'ack'}
                        style={{ background: 'var(--green)', color: '#000', fontWeight: 600 }}>
                  {acting === 'ack' ? '…' : '✓ Acknowledge Slot'}
                </button>
              )}
              <button onClick={doWithdraw} disabled={acting === 'withdraw'}
                      style={{ background: 'var(--bg3)', color: 'var(--red)',
                               border: '1px solid #6b2c2c', marginLeft: 'auto' }}>
                {acting === 'withdraw' ? '…' : 'Withdraw Application'}
              </button>
            </div>
          )}

          <EventTimeline appId={data.id} />
        </div>
      )}
    </div>
  );
}
