const { handler } = require('./_lib');

// GET /api/ping → which services are set up (no secrets).
module.exports = handler(async (req, res) => {
  res.json({
    ok: true,
    ai: Boolean(process.env.ANTHROPIC_API_KEY),
    eleven: Boolean(process.env.ELEVENLABS_API_KEY),
  });
}, { open: true });
