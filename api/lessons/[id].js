const { db, handler, body, idParam, str, HttpError, methodNotAllowed } = require('../_lib');

function cleanMessages(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'Սխալ հաղորդագրութիւններ։');
  return list.slice(-400).map((m) => ({
    role: m && m.role === 'assistant' ? 'assistant' : 'user',
    content: str(m && m.content, 60000),
  }));
}

// GET / PUT / DELETE /api/lessons/:id
module.exports = handler(async (req, res) => {
  const id = idParam(req);

  if (req.method === 'GET') {
    const { rows } = await db().query('SELECT * FROM parzban_lessons WHERE id = $1', [id]);
    if (!rows[0]) throw new HttpError(404, 'Դասը չգտնուեց։');
    return res.json(rows[0]);
  }

  if (req.method === 'PUT') {
    const b = body(req);
    const { rows: found } = await db().query('SELECT * FROM parzban_lessons WHERE id = $1', [id]);
    const cur = found[0];
    if (!cur) throw new HttpError(404, 'Դասը չգտնուեց։');
    const title = b.title === undefined ? cur.title : str(b.title, 200).trim() || cur.title;
    const messages = b.messages === undefined ? cur.messages : cleanMessages(b.messages);
    const { rows } = await db().query(
      `UPDATE parzban_lessons SET title = $2, messages = $3::jsonb, updated_at = now()
        WHERE id = $1 RETURNING id, title, updated_at`,
      [id, title, JSON.stringify(messages)]
    );
    return res.json(rows[0]);
  }

  if (req.method === 'DELETE') {
    await db().query('DELETE FROM parzban_lessons WHERE id = $1', [id]);
    return res.status(204).end();
  }

  throw methodNotAllowed();
});
