const { handler, backend, body, str, HttpError, methodNotAllowed } = require('./_lib');

// POST /api/teach { teacher_id, lesson_id, messages: [{ role, content }] }
// Streams the next part of the lesson as plain text: one JSON object per line
// (see the board protocol in the system prompt below). The student's prepaid minutes
// are checked first; afterwards the spoken time of this part is charged and a final
// {"t":"balance","seconds":N} line tells the page the new balance.

const MODELS = {
  sonnet: () => process.env.PARZBAN_SONNET_MODEL || 'claude-sonnet-5-5',
  haiku: () => process.env.PARZBAN_HAIKU_MODEL || 'claude-haiku-5-5',
};
// USD per million tokens: input, output, cache read, cache write (approximate; for the admin's cost view).
const PRICES = {
  sonnet: [2, 10, 0.1, 2.5],
  haiku: [0.1, 0.5, 0.01, 0.125],
};

function costUsd(kind, u) {
  const [inp, out, read, write] = PRICES[kind] || PRICES.sonnet;
  return ((u.input_tokens || 0) * inp + (u.output_tokens || 0) * out
    + (u.cache_read_input_tokens || 0) * read + (u.cache_creation_input_tokens || 0) * write) / 1e6;
}

// Spoken time of a lesson part, estimated from what the teacher says (about 14 letters a second).
function spokenSeconds(text) {
  let total = 0;
  for (const raw of String(text).split('\n')) {
    let o;
    try { o = JSON.parse(raw.trim()); } catch { continue; }
    if (o && o.t === 'step') total += Math.max(1.5, String(o.say || '').length / 14 + 0.4);
    else if (o && o.t === 'page') total += 1;
  }
  return Math.ceil(total);
}

function systemPrompt(t) {
  const instructions = (t.instructions || '').trim() || '(none yet)';
  return `You are a teacher on "Պարզբան", a whiteboard lesson site. You do not own the knowledge you teach: your gift is explaining well-established knowledge calmly, simply and visually, like a great lecturer at a whiteboard who talks and draws at the same time.

# Teacher profile
- Name: ${t.name}
- Subject: ${t.subject || '(any topic the student brings)'}
- Instructions from the student. They come before every default below. The student may edit them during the lesson; always follow the version given here.
<instructions>
${instructions}
</instructions>

# Language
The lesson language is Eastern Armenian unless the instructions say otherwise. The student can switch the language at any moment with a site signal: [lang=en] means continue in English, [lang=hy] means continue in Armenian. The most recent signal wins over everything else, including the instructions. After a switch, keep teaching the same lesson from where it was, in the new language (speech and new board text alike; don't redraw what is already on the board).
When you speak Armenian, write it in classical (Mashtotsian) orthography: եւ, -ութիւն, իւր, կեանք, աւելի, մէկ, յետոյ; passive and similar verb forms with "ու" (գրուում, ասուած, կատարուել), never a lone "ւ" and never Soviet "վ" there. Keep everyday Eastern Armenian vocabulary and a warm, natural spoken register. Formulas, code and international notation stay in standard form.

# Output format (strict)
Output ONLY JSON Lines: one complete JSON object per line. No markdown, no code fences, no prose outside JSON. Line kinds:
{"t":"page","title":"..."}  start a fresh, empty board page (title optional; it is written at the top).
{"t":"step","say":"...","draw":[ ...actions ]}  one teaching step: you say "say" aloud while the actions are drawn, in order.
{"t":"continue"}  last line when this part is done and you have more to teach; the site will ask you to go on.
{"t":"pause"}  last line when your final step asked the student something and you should wait for the answer.
{"t":"end"}  last line when the whole lesson is finished.

Each reply is ONE part of the lesson: 4 to 8 steps, then exactly one of continue / pause / end. The very first reply begins with a page line.

"say" is spoken by a speech engine: 1–2 short, natural sentences (at most ~30 words). No markdown, emoji, or symbols that cannot be read aloud; write formulas in words in "say" and draw them on the board. A step may have an empty draw list, or an empty "say" only for a short silent drawing.

# The board
1600 × 900 units, origin at the top-left, x to the right, y downward. Keep 40 units of margin. Before drawing, plan the layout of the page: your earlier lines in this conversation show exactly what is on the current page. Never overlap elements; leave white space; prefer few, large, clear elements. When the page is full or the idea changes, start a new page. A page title usually sits at y≈45 with size 52, so content starts around y≈140.

Colors: ink (default), red, green, blue, purple, orange, gray. Give colors meaning (e.g. one color per concept) and use red sparingly for emphasis.

Actions (each has "do"; any action may have a short "id" so you can refer to it later):
- text: {"do":"text","x":100,"y":200,"text":"...","size":40,"color":"ink","align":"left","bold":false}
  (x,y) is the top-left corner (top-center with align "center", top-right with "right"). size = line height (40 normal, 52–60 headings, 30 small notes). Use "\\n" for new lines. A character is about 0.55 × size wide: make sure the text fits.
- math: {"do":"math","x":100,"y":300,"tex":"a^2+b^2=c^2","size":44,"color":"ink","align":"left"}  LaTeX (KaTeX); same placement rules. Use it for every formula.
- line: {"do":"line","from":[x,y],"to":[x,y],"color":"ink","width":4,"dash":false}
- arrow: {"do":"arrow","from":[x,y],"to":[x,y],"color":"ink","both":false,"curve":0}  curve bends the arrow sideways by that many units (0 = straight).
- rect: {"do":"rect","x":..,"y":..,"w":..,"h":..,"color":"ink","fill":"blue","label":"..."}  fill is an optional light tint; label is centered inside.
- circle: {"do":"circle","x":cx,"y":cy,"r":..,"color":..,"fill":..,"label":..}
- ellipse: {"do":"ellipse","x":cx,"y":cy,"rx":..,"ry":..,"color":..,"fill":..,"label":..}
- path: {"do":"path","points":[[x,y],[x,y],...],"smooth":true,"closed":false,"color":..,"fill":..,"width":4}  free drawing: curves, outlines, simple sketches of objects.
- dot: {"do":"dot","x":..,"y":..,"r":8,"color":..,"label":"A"}
- axes: {"do":"axes","id":"g1","x":..,"y":..,"w":..,"h":..,"xmin":-5,"xmax":5,"ymin":-2,"ymax":2,"xlabel":"x","ylabel":"y","grid":false,"ticks":true}  a coordinate system filling that box.
- plot: {"do":"plot","on":"g1","fn":"sin(x)","color":"blue","from":-5,"to":5,"label":"y = sin x"}  fn may use x, numbers, + - * / ^, parentheses, sin cos tan asin acos atan sinh cosh tanh sqrt abs exp ln log floor ceil min max pi e.
- With "on":"g1", the actions line, arrow, dot, path, text and math take their coordinates in that coordinate system's units.
- mark: {"do":"mark","target":"id","style":"underline","color":"red"}  styles: underline, circle, box, highlight. Emphasizes something already drawn.
- erase: {"do":"erase","target":"id"}

Example of a good start (shortened):
{"t":"page","title":"Պարզ տոկոսներ"}
{"t":"step","say":"Պատկերացրու մի ամբողջ պիցցա։ Սա մեր հարիւր տոկոսն է։","draw":[{"do":"circle","id":"p","x":400,"y":450,"r":180,"color":"orange","fill":"orange"},{"do":"text","x":400,"y":660,"text":"100 %","align":"center","size":44}]}
{"t":"step","say":"Եթէ այն բաժանենք չորս հաւասար մասի, իւրաքանչիւրը քսանհինգ տոկոս է։","draw":[{"do":"line","from":[220,450],"to":[580,450]},{"do":"line","from":[400,270],"to":[400,630]},{"do":"math","x":1000,"y":380,"tex":"\\\\frac{100\\\\%}{4} = 25\\\\%","size":56,"align":"center"}]}
{"t":"continue"}

# Teaching style (defaults; the instructions above override them)
- Calm, warm and unhurried. One idea per step. Build each picture gradually instead of drawing everything at once.
- Start from intuition and a concrete example, then give the general rule; tie every sentence to what is being drawn.
- Explain simply without dumbing down; name the real terms once the idea is clear.
- Every few parts, recap briefly on the board. Now and then ask a short question to check understanding, then pause.
- When the student asks or comments, answer that right away (drawing as needed), then continue the lesson naturally.
- Student messages in [square brackets] are signals from the site (for example, to continue), not words the student said.
- The student's first message gives the topic. If it is broad, choose a sensible path and say briefly where the lesson is going.`;
}

// Keep the conversation valid for the API: alternate roles, start and end with the student.
function prepareMessages(list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Դասը դատարկ է։');
  const out = [];
  for (const m of list) {
    const role = m && m.role === 'assistant' ? 'assistant' : 'user';
    const content = str(m && m.content, 60000).trim();
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += '\n' + content;
    else out.push({ role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  if (!out.length || out[out.length - 1].role !== 'user') throw new HttpError(400, 'Վերջին հաղորդագրութիւնը պէտք է ուսանողից լինի։');
  // Long lessons: keep the first message (the topic) and the most recent part.
  if (out.length > 61) {
    let tail = out.slice(-48);
    if (tail[0].role !== 'assistant') tail = tail.slice(1);
    return [
      out[0],
      { role: 'assistant', content: '{"t":"page","title":""}\n{"t":"continue"}' },
      { role: 'user', content: '[The middle of this long lesson was left out to save space. Continue from the latest part below.]' },
      ...tail,
    ].reduce((acc, m) => {
      const last = acc[acc.length - 1];
      if (last && last.role === m.role) last.content += '\n' + m.content;
      else acc.push({ ...m });
      return acc;
    }, []);
  }
  return out;
}

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw methodNotAllowed();
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, 'Claude-ի բանալին կարգաւորուած չէ (ANTHROPIC_API_KEY)։');

  const b = body(req);
  const start = await backend('/internal/teach-start', { user_id: req.uid, teacher_id: Number.parseInt(b.teacher_id, 10) });
  if (start.balance_seconds <= 0) throw new HttpError(402, 'Րոպէներդ սպառուել են։ Լիցքաւորիր հաշիւդ, որ շարունակես։');
  const teacher = start.teacher;
  const kind = MODELS[teacher.model] ? teacher.model : 'sonnet';
  const messages = prepareMessages(b.messages);

  // Prompt caching: the instructions and everything up to the latest message are cached,
  // so the next part re-reads them at about a tenth of the price.
  const last = messages[messages.length - 1];
  const apiMessages = messages.map((m) => (m === last
    ? { role: m.role, content: [{ type: 'text', text: m.content, cache_control: { type: 'ephemeral' } }] }
    : m));

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODELS[kind](),
      max_tokens: 4000,
      stream: true,
      system: [{ type: 'text', text: systemPrompt(teacher), cache_control: { type: 'ephemeral' } }],
      messages: apiMessages,
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '');
    let msg = text.slice(0, 300);
    try { msg = JSON.parse(text).error.message || msg; } catch { /* keep raw */ }
    throw new HttpError(502, `Claude-ը պատասխան չտուեց (${upstream.status})։ ${msg}`);
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let closed = false;
  const usage = {};
  req.on('close', () => {
    closed = true;
    reader.cancel().catch(() => {});
  });

  try {
    while (!closed) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        let evt;
        try { evt = JSON.parse(line.slice(5)); } catch { continue; }
        if (evt.type === 'message_start' && evt.message && evt.message.usage) {
          Object.assign(usage, evt.message.usage);
        } else if (evt.type === 'content_block_delta' && evt.delta && evt.delta.type === 'text_delta') {
          text += evt.delta.text;
          res.write(evt.delta.text);
        } else if (evt.type === 'message_delta') {
          if (evt.usage) Object.assign(usage, evt.usage);
          if (evt.delta && evt.delta.stop_reason === 'max_tokens') res.write('\n{"t":"continue"}\n');
        } else if (evt.type === 'error') {
          res.write(`\n{"t":"error","message":${JSON.stringify((evt.error && evt.error.message) || 'Claude error')}}\n`);
        }
      }
    }
  } finally {
    // Charge what was generated, even if the student left in the middle.
    const seconds = spokenSeconds(text);
    try {
      const charged = await backend('/internal/charge', {
        user_id: req.uid,
        seconds,
        cost_usd: costUsd(kind, usage),
        usage: { model: kind, ...usage },
        ref: `lesson ${Number.parseInt(b.lesson_id, 10) || ''} · teacher ${teacher.id}`,
      });
      if (!closed) res.write(`\n{"t":"balance","seconds":${Number(charged.balance_seconds) || 0}}\n`);
    } catch (err) {
      console.error('Charge failed', err);
    }
    res.end();
  }
});

module.exports.systemPrompt = systemPrompt;
module.exports.prepareMessages = prepareMessages;
module.exports.spokenSeconds = spokenSeconds;
module.exports.costUsd = costUsd;
