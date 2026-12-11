const { handler } = require('./_lib');

// GET /api/ping → checks the access key and tells which services are set up.
module.exports = handler(async (req, res) => {
  res.json({
    ok: true,
    ai: Boolean(process.env.ANTHROPIC_API_KEY),
    voice: Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
    db: Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL),
  });
}, { needsDb: false });
