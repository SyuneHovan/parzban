const { db, handler, body, str, HttpError, methodNotAllowed } = require('../_lib');

// GET  /api/lessons?teacher=ID → lessons of a teacher
// POST /api/lessons             → create a lesson { teacher_id, title }
module.exports = handler(async (req, res) => {
  if (req.method === 'GET') {
    const teacher = Number.parseInt(req.query.teacher, 10);
    if (!Number.isInteger(teacher)) throw new HttpError(400, 'Նշիր դասախօսին։');
    const { rows } = await db().query(
      `SELECT id, teacher_id, title, created_at, updated_at, jsonb_array_length(messages) AS turns
         FROM parzban_lessons WHERE teacher_id = $1 ORDER BY updated_at DESC`,
      [teacher]
    );
    return res.json(rows);
  }

  if (req.method === 'POST') {
    const b = body(req);
    const teacher = Number.parseInt(b.teacher_id, 10);
    if (!Number.isInteger(teacher)) throw new HttpError(400, 'Նշիր դասախօսին։');
    const { rows: t } = await db().query('SELECT id FROM parzban_teachers WHERE id = $1', [teacher]);
    if (!t[0]) throw new HttpError(404, 'Դասախօսը չգտնուեց։');
    const { rows } = await db().query(
      'INSERT INTO parzban_lessons (teacher_id, title) VALUES ($1, $2) RETURNING *',
      [teacher, str(b.title, 200).trim() || 'Նոր դաս']
    );
    return res.status(201).json(rows[0]);
  }

  throw methodNotAllowed();
});
