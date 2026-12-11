const { db, handler, body, idParam, str, voice, rate, HttpError, methodNotAllowed } = require('../_lib');

// GET / PUT / DELETE /api/teachers/:id
module.exports = handler(async (req, res) => {
  const id = idParam(req);

  if (req.method === 'GET') {
    const { rows } = await db().query('SELECT * FROM parzban_teachers WHERE id = $1', [id]);
    if (!rows[0]) throw new HttpError(404, 'Դասախօսը չգտնուեց։');
    return res.json(rows[0]);
  }

  if (req.method === 'PUT') {
    const b = body(req);
    const { rows: found } = await db().query('SELECT * FROM parzban_teachers WHERE id = $1', [id]);
    const cur = found[0];
    if (!cur) throw new HttpError(404, 'Դասախօսը չգտնուեց։');
    const name = b.name === undefined ? cur.name : str(b.name, 80).trim();
    if (!name) throw new HttpError(400, 'Դասախօսի անունը պարտադիր է։');
    const { rows } = await db().query(
      `UPDATE parzban_teachers
          SET name = $2, subject = $3, instructions = $4, voice = $5, rate = $6, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [
        id,
        name,
        b.subject === undefined ? cur.subject : str(b.subject, 300).trim(),
        b.instructions === undefined ? cur.instructions : str(b.instructions, 8000),
        b.voice === undefined ? cur.voice : voice(b.voice, cur.voice),
        b.rate === undefined ? cur.rate : rate(b.rate, cur.rate),
      ]
    );
    return res.json(rows[0]);
  }

  if (req.method === 'DELETE') {
    await db().query('DELETE FROM parzban_teachers WHERE id = $1', [id]);
    return res.status(204).end();
  }

  throw methodNotAllowed();
});
