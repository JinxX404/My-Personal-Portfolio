// Per-call timeout for supabase-js (#141). The client has no global
// timeout option, but it accepts a custom global.fetch, so every auth /
// REST / storage call gets an AbortSignal deadline here instead of
// hanging forever on a captive-portal connection. Storage uploads of
// real image files get a longer budget than ordinary API calls.

export const SUPABASE_FETCH_TIMEOUT_MS = 30000;
export const SUPABASE_UPLOAD_TIMEOUT_MS = 120000;

const requestUrl = (input) => (typeof input === 'string' ? input : input?.url || '');
const requestMethod = (input, init) =>
  String(init?.method || input?.method || 'GET').toUpperCase();

/** Deadline for one supabase-js request, by URL + method. Pure. */
export function supabaseTimeoutFor(input, init) {
  const url = requestUrl(input);
  const method = requestMethod(input, init);
  const isUpload = /\/storage\/v1\/object\//.test(url) && method !== 'GET' && method !== 'HEAD';
  return isUpload ? SUPABASE_UPLOAD_TIMEOUT_MS : SUPABASE_FETCH_TIMEOUT_MS;
}

function mergeSignals(signals) {
  const present = signals.filter(Boolean);
  if (present.length === 0) return undefined;
  if (present.length === 1) return present[0];
  if (typeof AbortSignal !== 'undefined' && AbortSignal.any) {
    return AbortSignal.any(present);
  }
  const controller = new AbortController();
  for (const signal of present) {
    if (signal.aborted) { controller.abort(signal.reason); break; }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}

/**
 * Wrap a fetch implementation so each call aborts after its deadline.
 * A caller-supplied signal (init.signal or a Request's) still applies:
 * whichever fires first wins.
 */
export function createTimeoutFetch(fetchImpl, timeoutFor = supabaseTimeoutFor) {
  return (input, init = {}) => {
    const timeoutMs = timeoutFor(input, init);
    const deadline = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    const signal = mergeSignals([init?.signal || input?.signal, deadline]);
    return fetchImpl(input, { ...init, signal });
  };
}
