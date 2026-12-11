// Talking to the site's API. Every request carries the student's login token.
const TOKEN = 'parzban-token';
const USER = 'parzban-user';

const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } },
};

export const getToken = () => store.get(TOKEN);

export function setSession(token, user) {
  store.set(TOKEN, token);
  store.set(USER, user ? JSON.stringify(user) : '');
}

export function cachedUser() {
  try { return JSON.parse(store.get(USER) || 'null'); } catch { return null; }
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, raw = false, signal } = {}) {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Սխալ (${res.status})`;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch { /* not JSON */ }
    const err = new ApiError(res.status, msg);
    if (res.status === 401 && token) window.dispatchEvent(new CustomEvent('parzban:logout'));
    throw err;
  }
  if (raw) return res;
  if (res.status === 204) return null;
  return res.json();
}

const audioCache = new Map();

// Speech for a sentence: { url, engine } where engine is "elevenlabs" or "espeak".
// Cached for the session.
export function ttsUrl(text, voice, rate, lang = 'hy') {
  const k = `${voice}|${rate}|${lang}|${text}`;
  if (!audioCache.has(k)) {
    const p = api('/tts', { method: 'POST', body: { text, voice, rate, lang }, raw: true })
      .then(async (r) => ({ engine: r.headers.get('x-voice-engine') || '', url: URL.createObjectURL(await r.blob()) }));
    p.catch(() => audioCache.delete(k));
    audioCache.set(k, p);
  }
  return audioCache.get(k);
}
