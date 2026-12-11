const { db, handler, body, str, voice, rate, HttpError, methodNotAllowed } = require('../_lib');

// GET  /api/teachers  → list of teachers
// POST /api/teachers  → create a teacher
module.exports = handler(async (req, res) => {
  if (req.method === 'GET') {
    const { rows } = await db().query(
      `SELECT t.id, t.name, t.subject, t.voice, t.updated_at,
              (SELECT count(*)::int FROM parzban_lessons l WHERE l.teacher_id = t.id) AS lessons
         FROM parzban_teachers t
        ORDER BY t.updated_at DESC`
    );
    return res.json(rows);
  }

  if (req.method === 'POST') {
    const b = body(req);
    const name = str(b.name, 80).trim();
    if (!name) throw new HttpError(400, 'Դասախօսի անունը պարտադիր է։');
    const { rows } = await db().query(
      `INSERT INTO parzban_teachers (name, subject, instructions, voice, rate)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [name, str(b.subject, 300).trim(), str(b.instructions, 8000), voice(b.voice), rate(b.rate)]
    );
    return res.status(201).json(rows[0]);
  }

  throw methodNotAllowed();
});
