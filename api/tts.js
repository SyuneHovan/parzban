const { handler, body, str, voice, rate, HttpError, methodNotAllowed } = require('./_lib');

// POST /api/tts { text, voice, rate } → MP3 audio from Azure Speech.

function xml(s) {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw methodNotAllowed();
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) throw new HttpError(503, 'Ձայնը կարգաւորուած չէ (AZURE_SPEECH_KEY, AZURE_SPEECH_REGION)։');

  const b = body(req);
  const text = str(b.text, 1500).trim();
  if (!text) throw new HttpError(400, 'Դատարկ տեքստ։');
  const v = voice(b.voice);
  const lang = v.split('-').slice(0, 2).join('-');
  const r = rate(b.rate);
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">` +
    `<voice name="${v}"><prosody rate="${r >= 0 ? '+' : ''}${r}%">${xml(text)}</prosody></voice></speak>`;

  const upstream = await fetch(`https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'parzban',
    },
    body: ssml,
  });
  if (!upstream.ok) {
    const detail = (await upstream.text().catch(() => '')).slice(0, 200);
    throw new HttpError(502, `Ձայնի ծառայութիւնը պատասխան չտուեց (${upstream.status})։ ${detail}`);
  }
  const audio = Buffer.from(await upstream.arrayBuffer());
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.status(200).send(audio);
}, { needsDb: false });
