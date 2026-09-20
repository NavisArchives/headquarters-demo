// Fetch wrapper shared by app.js and the screens.
//
// Every route is same-origin, authenticated already, and answers JSON. A 401
// or 403 means the session ended (Access or the password-mode cookie expired
// mid-use) — there is nothing a screen can usefully do about that itself, so
// this fires a global event and lets app.js take over the whole page.

export class ApiError extends Error {
  constructor(message, { status = 0, field = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.field = field;
  }
}

export async function apiFetch(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { Accept: 'application/json', ...(options.headers || {}) },
    });
  } catch (networkError) {
    throw new ApiError(networkError?.message || 'network error', { status: 0 });
  }

  if (response.status === 401 || response.status === 403) {
    window.dispatchEvent(new CustomEvent('hq:session-ended'));
    throw new ApiError('your session ended', { status: response.status });
  }

  if (response.status === 204) return null;

  const raw = await response.text();
  let body = null;
  if (raw) {
    try { body = JSON.parse(raw); } catch { body = null; }
  }

  if (!response.ok) {
    const message = (body && body.error) || `request failed (${response.status})`;
    throw new ApiError(message, { status: response.status, field: body?.field ?? null });
  }

  return body;
}
