const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Probe a public URL. A 401 or 403 counts as up: it proves something answered.
 * Never throws — a failed probe is a result, not an error.
 */
export async function probeHttp(url, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });
    const answered = response.ok || response.status === 401 || response.status === 403;
    return {
      kind: answered ? 'up' : 'down',
      code: response.status,
      detail: `${response.status} in ${Date.now() - started} ms`,
    };
  } catch (error) {
    return {
      kind: 'unknown',
      detail: error.name === 'AbortError' ? `no answer in ${timeoutMs} ms` : error.message,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One call lists every Worker on the account with its modified_on.
 * Degrades to {} on any failure: deploy timestamps are a nice-to-have.
 */
export async function fetchDeployTimes(env, fetchImpl = fetch) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) return {};

  try {
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/workers/scripts`,
      { headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` } },
    );
    if (!response.ok) return {};

    const body = await response.json();
    const times = {};
    for (const script of body.result ?? []) {
      if (script.id && script.modified_on) times[script.id] = script.modified_on;
    }
    return times;
  } catch {
    return {};
  }
}

/**
 * Counts only — the LEADS endpoint never returns lead records.
 * Degrades to null so the card simply loses its numbers.
 */
export async function fetchLeadsSummary(env, fetchImpl = fetch) {
  if (!env.LEADS_SUMMARY_URL || !env.LEADS_SUMMARY_SECRET) return null;

  try {
    const response = await fetchImpl(env.LEADS_SUMMARY_URL, {
      headers: { 'X-HQ-Secret': env.LEADS_SUMMARY_SECRET },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}
