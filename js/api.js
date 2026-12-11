// Talking to the site's own API. Every request carries the access key.
const KEY = 'parzban-key';

export function getKey() {
  try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
}

export function setKey(k) {
  try {
    if (k) localStorage.setItem(KEY, k);
    else localStorage.removeItem(KEY);
  } catch { /* private mode */ }
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, raw = false, signal, key } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    headers: {
      'x-parzban-key': key ?? getKey(),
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
    throw new ApiError(res.status, msg);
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
