const { handler, body, str, rate, HttpError, methodNotAllowed } = require('./_lib');

// POST /api/tts { text, voice, rate, lang } → speech audio.
// 1) ElevenLabs (ELEVENLABS_API_KEY), natural voice, Armenian and English.
// 2) If that is missing or fails (e.g. the free monthly limit is used up): eSpeak NG,
//    free and open source, robotic but unlimited.
// The "X-Voice-Engine" response header says which one spoke.

const DEFAULT_VOICE = () => process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL';
const MODEL = () => process.env.ELEVENLABS_MODEL || 'eleven_v4';
const VOICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

async function eleven(text, voiceId, speed, lang) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  const call = (withLang) => fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_64`,
    {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: MODEL(),
        ...(withLang ? { language_code: lang } : {}),
        voice_settings: { stability: 0.55, similarity_boost: 0.75, speed },
      }),
    }
  );
  let res = await call(true);
  if (res.status === 400 || res.status === 422) res = await call(false); // model without language_code
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    console.warn('ElevenLabs failed', res.status, detail);
    return null;
  }
  return Buffer.from(await res.arrayBuffer());
}

let espeakModule = null;
async function espeak(text, lang, r) {
  if (!espeakModule) espeakModule = require('text2wav');
  const out = await espeakModule(text, {
    voice: lang === 'en' ? 'en-us' : 'hy',
    speed: Math.round(150 * (1 + r / 100)),
    pitch: 45,
  });
  return Buffer.from(out);
}

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw methodNotAllowed();
  const b = body(req);
  const text = str(b.text, 1500).trim();
  if (!text) throw new HttpError(400, 'Դատարկ տեքստ։');
  const lang = b.lang === 'en' ? 'en' : 'hy';
  const r = rate(b.rate);
  const voiceId = VOICE_ID_RE.test(String(b.voice || '')) ? String(b.voice) : DEFAULT_VOICE();
  const speed = Math.max(0.7, Math.min(1.2, 1 + r / 100));

  let audio = null;
  try {
    audio = await eleven(text, voiceId, speed, lang);
  } catch (err) {
    console.warn('ElevenLabs error', err.message);
  }
  if (audio) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-Voice-Engine', 'elevenlabs');
  } else {
    try {
      audio = await espeak(text, lang, r);
    } catch (err) {
      console.error('eSpeak failed', err);
      throw new HttpError(503, 'Ձայնը հիմա անհասանելի է։');
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('X-Voice-Engine', 'espeak');
  }
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.status(200).send(audio);
});
