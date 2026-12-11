// Shared helpers for the API functions: access key, errors, input checks.
// Teachers and lessons live in the aghbyur backend (see vercel.json rewrites).
// Files whose names start with "_" are not turned into endpoints by Vercel.
const { timingSafeEqual, createHash } = require('crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function keysMatch(given, expected) {
  const a = createHash('sha256').update(String(given)).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

// Every endpoint needs the access key in the "x-parzban-key" header, because the
// lessons spend paid AI and speech credits.
function checkKey(req) {
  const expected = process.env.PARZBAN_KEY;
  if (!expected) throw new HttpError(503, 'Մուտքի բանալին կարգաւորուած չէ (PARZBAN_KEY)։');
  const given = req.headers['x-parzban-key'];
  if (!given || !keysMatch(given, expected)) throw new HttpError(401, 'Սխալ մուտքի բանալի։');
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

// Wraps a handler: access key, JSON errors.
function handler(fn) {
  return async (req, res) => {
    try {
      checkKey(req);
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

module.exports = { handler, HttpError, body, str, voice, rate, VOICE_RE, methodNotAllowed };
