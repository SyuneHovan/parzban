const { handler } = require('./_lib');

// GET /api/ping → checks the access key and tells which services are set up.
module.exports = handler(async (req, res) => {
  res.json({
    ok: true,
    ai: Boolean(process.env.ANTHROPIC_API_KEY),
    voice: true, // eSpeak always works
    eleven: Boolean(process.env.ELEVENLABS_API_KEY),
  });
});
