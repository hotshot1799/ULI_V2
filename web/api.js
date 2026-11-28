// The Apps Script web-app URL. Not a secret: anyone who opens the join page can see it.
// Change this to your own deployment's /exec URL.
export const API_URL = 'https://script.google.com/macros/s/AKfycbxDJ-mtImi-fvQscfWtzg36FPBEw3k4uf7jUwrYDlsepvl99EoSTvvV3pN4kTs8lnU1/exec';

// text/plain keeps the request "simple", so the browser sends no CORS preflight
// (Apps Script cannot answer one).
export async function call(body, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return await res.json();
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    clearTimeout(timer);
  }
}
