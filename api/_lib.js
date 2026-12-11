// Shared helpers for the API functions: database, schema, access key, errors.
// Files whose names start with "_" are not turned into endpoints by Vercel.
const { Pool } = require('pg');
const { timingSafeEqual, createHash } = require('crypto');

let pool = null;
let schemaReady = null;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function db() {
  if (!pool) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new HttpError(503, 'Տուեալների բազան կարգաւորուած չէ (DATABASE_URL)։');
    pool = new Pool({ connectionString: url, max: 3 });
  }
  return pool;
}

async function ready() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const p = db();
      await p.query(`CREATE TABLE IF NOT EXISTS parzban_teachers (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        instructions TEXT NOT NULL DEFAULT '',
        voice TEXT NOT NULL DEFAULT 'hy-AM-AnahitNeural',
        rate INTEGER NOT NULL DEFAULT -8,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      await p.query(`CREATE TABLE IF NOT EXISTS parzban_lessons (
        id SERIAL PRIMARY KEY,
        teacher_id INTEGER NOT NULL REFERENCES parzban_teachers(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        messages JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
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

function idParam(req) {
  const id = Number.parseInt(req.query.id, 10);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Սխալ համար։');
  return id;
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

// Wraps a handler: access key, schema, JSON errors.
function handler(fn, { needsDb = true } = {}) {
  return async (req, res) => {
    try {
      checkKey(req);
      if (needsDb) await ready();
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

module.exports = { db, ready, handler, HttpError, idParam, body, str, voice, rate, VOICE_RE, methodNotAllowed };
