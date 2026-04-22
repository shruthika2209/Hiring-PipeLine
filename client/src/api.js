const BASE = process.env.REACT_APP_API_URL || 'http://localhost:4000';

function getToken() {
  return localStorage.getItem('hp_token');
}

async function api(path, options = {}) {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = body;
    throw err;
  }
  return res.json();
}

// ── Auth ─────────────────────────────────────────────────────────────────────
export const login         = (email, password)    => api('/auth/login',    { method: 'POST', body: JSON.stringify({ email, password }) });
export const register      = (payload)            => api('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
export const getMe         = ()                   => api('/auth/me');

// ── Jobs ─────────────────────────────────────────────────────────────────────
export const getJobs       = (params = {})        => api(`/jobs?limit=${params.limit||20}&offset=${params.offset||0}`);
export const createJob     = (data)               => api('/jobs',          { method: 'POST', body: JSON.stringify(data) });
export const getJob        = (jobId)              => api(`/jobs/${jobId}`);
export const getJobPipeline= (jobId, params = {}) => api(`/jobs/${jobId}/pipeline?limit=${params.limit||50}&offset=${params.offset||0}`);
export const getJobAnalytics=(jobId)              => api(`/jobs/${jobId}/analytics`);
export const updateJobStatus=(jobId, status)      => api(`/admin/jobs/${jobId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });

// ── Applications ─────────────────────────────────────────────────────────────
export const applyForJob   = (jobId, data)        => api(`/jobs/${jobId}/apply`, { method: 'POST', body: JSON.stringify(data) });
export const getAppStatus  = (appId)              => api(`/applications/${appId}/status`);
export const getAppEvents  = (appId)              => api(`/applications/${appId}/events`);
export const exitApplication=(appId, reason)      => api(`/applications/${appId}/exit`, { method: 'POST', body: JSON.stringify({ reason }) });

// ── Admin actions ─────────────────────────────────────────────────────────────
export const forcePromote  = (appId)              => api(`/admin/applications/${appId}/force-promote`, { method: 'POST' });
export const forceAccept   = (appId)              => api(`/admin/applications/${appId}/force-accept`,  { method: 'POST' });
export const forceReject   = (appId)              => api(`/admin/applications/${appId}/force-reject`,  { method: 'POST' });
export const setPriority   = (appId)              => api(`/admin/applications/${appId}/priority`,      { method: 'POST' });
export const updateStage   = (appId, stage)       => api(`/admin/applications/${appId}/stage`,         { method: 'PATCH', body: JSON.stringify({ stage }) });
export const bulkImport    = (jobId, candidates)  => api(`/admin/jobs/${jobId}/bulk-import`,           { method: 'POST', body: JSON.stringify({ candidates }) });

// ── Notes ─────────────────────────────────────────────────────────────────────
export const addNote       = (appId, data)        => api(`/admin/applications/${appId}/notes`, { method: 'POST', body: JSON.stringify(data) });
export const getNotes      = (appId)              => api(`/admin/applications/${appId}/notes`);

// ── Webhooks ──────────────────────────────────────────────────────────────────
export const createWebhook = (jobId, data)        => api(`/admin/jobs/${jobId}/webhooks`, { method: 'POST', body: JSON.stringify(data) });
export const listWebhooks  = (jobId)              => api(`/admin/jobs/${jobId}/webhooks`);
export const deleteWebhook = (webhookId)          => api(`/admin/webhooks/${webhookId}`,  { method: 'DELETE' });

// ── Aliases (used by ApplyPage, ApplicantView) ────────────────────────────────
export const applyToJob      = applyForJob;   // ApplyPage uses applyToJob
export const getStatus       = getAppStatus;  // ApplicantView uses getStatus
export const getEvents       = getAppEvents;  // ApplicantView uses getEvents
export const acknowledge     = (appId)        => api(`/applications/${appId}/acknowledge`, { method: 'POST' });
