// Shared helpers for the API functions: access key, errors, input checks.
// Accounts, teachers and lessons live in the aghbyur backend (see vercel.json rewrites).
// Files whose names start with "_" are not turned into endpoints by Vercel.
const { timingSafeEqual, createHmac } = require('crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const BACKEND = () => (process.env.PARZBAN_BACKEND || 'https://aghbyur.vercel.app/parzban').replace(/\/$/, '');

function secret() {
  const s = process.env.PARZBAN_SECRET;
  if (!s) throw new HttpError(503, 'Պարզբանը կարգաւորուած չէ (PARZBAN_SECRET)։');
  return s;
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// Login tokens are signed by aghbyur with the shared PARZBAN_SECRET; here we only check them.
function userId(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  const [payload, sig] = String((m && m[1]) || '').split('.');
  if (payload && sig) {
    const good = createHmac('sha256', secret()).update(payload).digest('base64url');
    if (same(sig, good)) {
      try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        if (data.exp > Date.now() && Number.isInteger(data.uid)) return data.uid;
      } catch { /* bad token */ }
    }
  }
  throw new HttpError(401, 'Մուտք գործիր։');
}

// Server-to-server call to aghbyur.
async function backend(path, payload) {
  const res = await fetch(`${BACKEND()}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-parzban-internal': secret() },
    body: JSON.stringify(payload),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status === 404 ? 404 : res.status === 401 ? 401 : 502, j.error || `Backend error ${res.status}`);
  return j;
}

function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) {
    try {
      return JSON.parse(req.body);
    } catch {
      throw new HttpError(400, 'Սխալ JSON։');
    }
  }
  return {};
}

function str(value, max, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value).slice(0, max);
}

const VOICE_RE = /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$/;

function voice(value, fallback = 'hy-AM-AnahitNeural') {
  return VOICE_RE.test(String(value || '')) ? String(value) : fallback;
}

function rate(value, fallback = -8) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(-50, Math.min(50, n));
}

// Wraps a handler: signed-in user (req.uid) unless { open: true }, JSON errors.
function handler(fn, { open = false } = {}) {
  return async (req, res) => {
    try {
      if (!open) req.uid = userId(req);
      await fn(req, res);
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error(err);
      if (!res.headersSent) {
        res.status(status).json({ error: status >= 500 && !err.status ? 'Սերուերի սխալ։' : err.message });
      } else {
        try { res.end(); } catch { /* already closed */ }
      }
    }
  };
}

function methodNotAllowed() {
  return new HttpError(405, 'Այս գործողութիւնը չի թոյլատրուում։');
}

module.exports = { handler, backend, HttpError, body, str, voice, rate, VOICE_RE, methodNotAllowed };
