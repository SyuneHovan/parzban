const { handler } = require('./_lib');

// GET /api/voices → ElevenLabs voices of this account, for the teacher form.
// Falls back to a few well-known ElevenLabs voices if the list can't be read.
const FALLBACK = [
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George' },
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel' },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam' },
];

module.exports = handler(async (req, res) => {
  const key = process.env.ELEVENLABS_API_KEY;
  let voices = FALLBACK;
  if (key) {
    try {
      const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
      if (r.ok) {
        const j = await r.json();
        const list = (j.voices || []).map((v) => ({
          id: v.voice_id,
          name: [v.name, v.labels && v.labels.gender, v.labels && v.labels.accent].filter(Boolean).join(' · '),
        }));
        if (list.length) voices = list;
      }
    } catch { /* use fallback */ }
  }
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.json({ voices, default: process.env.ELEVENLABS_VOICE_ID || FALLBACK[0].id, eleven: Boolean(key) });
});
