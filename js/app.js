// Պարզբան — pages and navigation (hash routes):
//   #/                 teachers
//   #/new              new teacher
//   #/t/:id            a teacher and their lessons
//   #/t/:id/edit       edit a teacher
//   #/lesson/:id       a lesson on the whiteboard
import { api, getKey, setKey, ttsUrl, ApiError } from './api.js';
import { Board } from './board.js';
import { Player } from './player.js';

const app = document.getElementById('app');
let status = null; // { ai, voice, db }
let cleanup = null;

let voicesCache = null;
const loadVoices = () => (voicesCache ||= api('/voices').catch(() => ({ voices: [], default: '' })));
const SAMPLE = 'Բարեւ։ Ես քո դասախօսն եմ։ Եկ միասին հանգիստ ու պարզ սովորենք։';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = (d) => {
  try { return new Date(d).toLocaleDateString('hy-AM', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return ''; }
};
const $ = (sel, root = app) => root.querySelector(sel);

function setTitle(t) {
  document.title = t ? `${t} · Պարզբան` : 'Պարզբան — պարզ ու պատկերաւոր դասեր';
}

function header(back) {
  return `<header class="top">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Յետ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></a>` : ''}
    <a class="brand" href="#/"><img src="/favicon.svg" alt="" width="28" height="28"><span>Պարզբան</span></a>
  </header>`;
}

function showError(err) {
  if (err instanceof ApiError && err.status === 401) {
    setKey('');
    return renderLogin('Բանալին սխալ է կամ փոխուել է։');
  }
  app.innerHTML = `${header('#/')}<main class="wrap"><div class="card notice error"><h1>Ինչ-որ բան սխալ գնաց</h1><p>${esc(err.message)}</p><a class="btn" href="#/">Գլխաւոր էջ</a></div></main>`;
}

// ---------- access key ----------
function renderLogin(message) {
  setTitle('Մուտք');
  app.innerHTML = `<main class="login">
    <form class="card" id="login">
      <img src="/favicon.svg" alt="" width="56" height="56">
      <h1>Պարզբան</h1>
      <p class="muted">Դասախօսներ, որ պատմում են ու միաժամանակ նկարում գրատախտակին։</p>
      <label for="key">Մուտքի բանալի</label>
      <input id="key" type="password" autocomplete="current-password" required placeholder="PARZBAN_KEY">
      <p class="error-text" role="alert">${esc(message || '')}</p>
      <button class="btn primary" type="submit">Մտնել</button>
    </form>
  </main>`;
  $('#key').focus();
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = $('#key').value.trim();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      status = await api('/ping', { key });
      setKey(key);
      route();
    } catch (err) {
      $('.error-text').textContent = err.status === 401 ? 'Սխալ բանալի։' : err.message;
      btn.disabled = false;
    }
  });
}

function setupNotes() {
  if (!status) return '';
  const notes = [];
  if (!status.ai) notes.push('Claude-ի բանալին դեռ դրուած չէ (ANTHROPIC_API_KEY)։');
  if (!status.eleven) notes.push('ElevenLabs-ի բանալին դեռ դրուած չէ (ELEVENLABS_API_KEY). առայժմ խօսում է անվճար, բայց ռոբոտային eSpeak ձայնը։');
  if (!notes.length) return '';
  return `<div class="card notice"><strong>Կարգաւորում</strong><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul><p class="muted">Տես README-ն՝ ինչպէս աւելացնել դրանք Vercel-ում։</p></div>`;
}

// ---------- teachers ----------
async function renderHome() {
  setTitle('');
  app.innerHTML = `${header()}<main class="wrap"><p class="muted">Բեռնուում է…</p></main>`;
  const teachers = await api('/teachers');
  app.innerHTML = `${header()}<main class="wrap">
    <section class="hero">
      <h1>Քո դասախօսները</h1>
      <p class="muted">Ամէն դասախօս ունի իր թեման ու ոճը։ Նա բացատրում է ձայնով ու միաժամանակ նկարում տախտակին։</p>
    </section>
    ${setupNotes()}
    <ul class="grid">
      ${teachers.map((t) => `<li><a class="card teacher" href="#/t/${t.id}">
        <span class="avatar" aria-hidden="true">${esc(Array.from(t.name)[0] || '?')}</span>
        <span class="t-name">${esc(t.name)}</span>
        <span class="muted">${esc(t.subject || 'Ցանկացած թեմա')}</span>
        <span class="chip">${t.lessons} դաս</span>
      </a></li>`).join('')}
      <li><a class="card teacher add" href="#/new"><span class="plus" aria-hidden="true">+</span><span class="t-name">Նոր դասախօս</span></a></li>
    </ul>
    ${teachers.length ? '' : '<p class="muted center">Դեռ դասախօս չկայ։ Ստեղծիր առաջինը՝ տուր թեմա ու ասա, թէ ինչպէս բացատրի։</p>'}
  </main>`;
}

function teacherForm(t, voices) {
  const v = t || { name: '', subject: '', instructions: '', voice: voices.default, rate: -8 };
  const list = voices.voices.slice();
  if (v.voice && !list.some((x) => x.id === v.voice)) list.unshift({ id: v.voice, name: v.voice });
  return `<form class="card form" id="tform">
    <label for="f-name">Անուն</label>
    <input id="f-name" name="name" required maxlength="80" value="${esc(v.name)}" placeholder="Օր.՝ Արամ">

    <label for="f-subject">Ի՞նչ է դասաւանդում</label>
    <input id="f-subject" name="subject" maxlength="300" value="${esc(v.subject)}" placeholder="Օր.՝ ֆիզիկա, ծրագրաւորում, պատմութիւն…">

    <label for="f-instr">Հրահանգներ</label>
    <p class="help" id="instr-help">Ինչպէս բացատրի, ինչ ոճով, ինչքան նկարի։ Կարող ես փոխել ցանկացած պահի, նաեւ դասի ընթացքում։</p>
    <textarea id="f-instr" name="instructions" rows="8" aria-describedby="instr-help" placeholder="Օրինակ՝
• Բացատրիր այնպէս, կարծես առաջին անգամ եմ լսում։
• Ամէն նոր գաղափար սկսիր կեանքից վերցուած օրինակով։
• Շատ նկարիր, քիչ գրիր։
• Ամէն 3–4 մասից յետոյ ինձ մի հարց տուր։">${esc(v.instructions)}</textarea>

    <fieldset>
      <legend>Ձայն</legend>
      <div class="row">
        <select name="voice" aria-label="Ձայն">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === v.voice ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <button type="button" class="btn" id="listen">▶ Լսել</button>
      </div>
      <label for="f-rate">Խօսքի արագութիւն</label>
      <div class="row range"><span class="muted">դանդաղ</span><input id="f-rate" name="rate" type="range" min="-30" max="20" step="2" value="${Number(v.rate) || 0}"><span class="muted">արագ</span></div>
    </fieldset>

    <p class="error-text" role="alert"></p>
    <div class="row end">
      ${t ? '<button type="button" class="btn danger" id="del">Ջնջել դասախօսին</button>' : ''}
      <button class="btn primary" type="submit">Պահել</button>
    </div>
  </form>`;
}

function formValues(form) {
  const d = new FormData(form);
  return {
    name: d.get('name'),
    subject: d.get('subject'),
    instructions: d.get('instructions'),
    voice: d.get('voice'),
    rate: Number(d.get('rate')),
  };
}

function wireListen(form) {
  const audio = new Audio();
  $('#listen', form).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const v = formValues(form);
    btn.disabled = true;
    try {
      const r = await ttsUrl(SAMPLE, v.voice, v.rate, 'hy');
      audio.src = r.url;
      if (r.engine === 'espeak') $('.error-text', form).textContent = 'Սա պահեստային eSpeak ձայնն է. ElevenLabs-ը հիմա չի աշխատում։';
      await audio.play();
    } catch (err) {
      $('.error-text', form).textContent = `Ձայնը չաշխատեց. ${err.message}`;
    } finally {
      btn.disabled = false;
    }
  });
}

async function renderTeacherForm(id) {
  const [t, voices] = await Promise.all([id ? api(`/teachers/${id}`) : null, loadVoices()]);
  setTitle(t ? `${t.name} · խմբագրել` : 'Նոր դասախօս');
  app.innerHTML = `${header(t ? `#/t/${t.id}` : '#/')}<main class="wrap narrow">
    <h1>${t ? `Խմբագրել՝ ${esc(t.name)}` : 'Նոր դասախօս'}</h1>
    ${teacherForm(t, voices)}
  </main>`;
  const form = $('#tform');
  wireListen(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    try {
      const saved = await api(t ? `/teachers/${t.id}` : '/teachers', { method: t ? 'PUT' : 'POST', body: formValues(form) });
      location.hash = `#/t/${saved.id}`;
    } catch (err) {
      $('.error-text', form).textContent = err.message;
      btn.disabled = false;
    }
  });
  if (t) {
    $('#del', form).addEventListener('click', async () => {
      if (!window.confirm(`Ջնջե՞լ «${t.name}» դասախօսին ու նրա բոլոր դասերը։`)) return;
      await api(`/teachers/${t.id}`, { method: 'DELETE' });
      location.hash = '#/';
    });
  }
}

async function renderTeacher(id) {
  const [t, lessons] = await Promise.all([api(`/teachers/${id}`), api(`/lessons?teacher=${id}`)]);
  setTitle(t.name);
  app.innerHTML = `${header('#/')}<main class="wrap narrow">
    <section class="t-head">
      <span class="avatar big" aria-hidden="true">${esc(Array.from(t.name)[0] || '?')}</span>
      <div>
        <h1>${esc(t.name)}</h1>
        <p class="muted">${esc(t.subject || 'Ցանկացած թեմա')}</p>
      </div>
      <a class="btn" href="#/t/${t.id}/edit">Խմբագրել</a>
    </section>

    <form class="card start" id="newlesson">
      <label for="topic"><h2>Նոր դաս</h2></label>
      <div class="row">
        <input id="topic" maxlength="200" placeholder="Ի՞նչ ենք այսօր սովորում։ Օր.՝ ինչպէս են աշխատում ատոմները">
        <button class="btn primary" type="submit">Սկսել</button>
      </div>
    </form>

    <h2>Նախորդ դասեր</h2>
    ${lessons.length ? `<ul class="lessons">${lessons.map((l) => `<li class="card lesson-row">
      <a href="#/lesson/${l.id}"><span class="l-title">${esc(l.title)}</span><span class="muted">${date(l.updated_at)}</span></a>
      <button class="icon-btn" data-del="${l.id}" aria-label="Ջնջել «${esc(l.title)}» դասը"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>
    </li>`).join('')}</ul>` : '<p class="muted">Դեռ դաս չկայ։</p>'}
  </main>`;
  $('#newlesson').addEventListener('submit', async (e) => {
    e.preventDefault();
    const topic = $('#topic').value.trim();
    const l = await api('/lessons', { method: 'POST', body: { teacher_id: t.id, title: topic || t.subject || 'Նոր դաս' } });
    location.hash = `#/lesson/${l.id}?start=1`;
  });
  app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!window.confirm('Ջնջե՞լ այս դասը։')) return;
    await api(`/lessons/${b.dataset.del}`, { method: 'DELETE' });
    renderTeacher(id);
  }));
}

// ---------- lesson ----------
async function renderLesson(id, params) {
  const lesson = await api(`/lessons/${id}`);
  const teacher = await api(`/teachers/${lesson.teacher_id}`);
  setTitle(lesson.title);
  app.innerHTML = `<div class="lesson" id="lesson">
    <header class="top lesson-top">
      <a class="icon-btn" href="#/t/${teacher.id}" aria-label="Յետ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></a>
      <div class="l-head"><strong>${esc(lesson.title)}</strong><span class="muted">${esc(teacher.name)}</span></div>
      <div class="pages" aria-label="Էջեր">
        <button class="icon-btn" id="prev" aria-label="Նախորդ էջ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
        <span id="pageno" aria-live="polite">1 / 1</span>
        <button class="icon-btn" id="nextp" aria-label="Յաջորդ էջ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
      </div>
      <button class="lang-btn" id="lang" aria-label="Դասի լեզուն"></button>
      <button class="icon-btn" id="instr" aria-label="Հրահանգներ" aria-expanded="false" aria-controls="drawer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M4 12h16M4 18h7M17 4v4M11 16v4"/></svg></button>
      <button class="icon-btn" id="full" aria-label="Ամբողջ էկրան"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
    </header>

    <div class="board-wrap">
      <div class="board" id="board" role="img" aria-label="Գրատախտակ"></div>
      <div class="start-overlay" id="overlay" hidden>
        <button class="btn primary big" id="go"></button>
      </div>
    </div>

    <p class="rotate-hint muted">Շրջիր հեռախօսը՝ տախտակն աւելի մեծ տեսնելու համար։</p>
    <p class="caption" id="caption" aria-live="polite"></p>
    <p class="state" id="state" role="status"></p>

    <form class="ask" id="ask">
      <button type="button" class="icon-btn round" id="pp" aria-label="Դադար"></button>
      <label class="sr-only" for="q">Հարց կամ մեկնաբանութիւն</label>
      <input id="q" autocomplete="off" placeholder="Հարց տուր կամ ասա, թէ ինչ փոխի…">
      <button type="button" class="icon-btn" id="mic" aria-label="Խօսել" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg></button>
      <button class="btn primary" type="submit">Ուղարկել</button>
    </form>

    <aside class="drawer" id="drawer" hidden aria-label="Դասախօսի հրահանգներ">
      <form id="dform">
        <h2>Դասախօսի հրահանգներ</h2>
        <p class="help">Փոփոխութիւնները կը գործեն դասի յաջորդ մասից։</p>
        <textarea name="instructions" rows="10" aria-label="Հրահանգներ">${esc(teacher.instructions)}</textarea>
        <label for="d-rate">Խօսքի արագութիւն</label>
        <div class="row range"><span class="muted">դանդաղ</span><input id="d-rate" name="rate" type="range" min="-30" max="20" step="2" value="${Number(teacher.rate) || 0}"><span class="muted">արագ</span></div>
        <div class="row end"><span class="muted" id="dsaved" role="status"></span><button type="button" class="btn" id="dclose">Փակել</button><button class="btn primary" type="submit">Պահել</button></div>
      </form>
    </aside>
  </div>`;

  const boardEl = $('#board');
  const board = new Board(boardEl);
  const pageno = $('#pageno');
  board.onPageChange = (i, n) => {
    pageno.textContent = `${i + 1} / ${n}`;
    $('#prev').disabled = i <= 0;
    $('#nextp').disabled = i >= n - 1;
    boardEl.setAttribute('aria-label', `Գրատախտակ, էջ ${i + 1}. ${board.describe()}`.slice(0, 600));
  };
  board.show(0);

  const caption = $('#caption');
  const stateEl = $('#state');
  const pp = $('#pp');
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" class="solid"/></svg>';
  let retry = null;
  let note = '';
  let noteAt = 0;
  const notice = (m) => { note = m; noteAt = Date.now(); stateEl.textContent = m; };

  const player = new Player({
    board,
    lesson,
    teacher,
    voiceOn: true,
    ui: {
      caption: (t) => { caption.textContent = t; },
      notice,
      error: (m, again) => {
        retry = again;
        stateEl.innerHTML = `${esc(m)} <button type="button" class="link" id="retry">Կրկին փորձել</button>`;
        $('#retry').addEventListener('click', () => { retry && retry(); });
      },
      state: (s, { paused }) => {
        pp.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
        pp.setAttribute('aria-label', paused ? 'Շարունակել' : 'Դադար');
        pp.disabled = !(s === 'teaching' || s === 'thinking');
        const text = {
          thinking: Date.now() - noteAt < 4000 ? note : 'Դասախօսը պատրաստուում է…',
          teaching: paused ? 'Դադար։' : (Date.now() - noteAt < 9000 ? note : ''),
          waiting: 'Դասախօսը սպասում է քո պատասխանին։',
          ended: 'Դասն աւարտուեց։ Կարող ես հարց տալ կամ խնդրել, որ շարունակի։',
          error: stateEl.textContent,
        }[s];
        if (text !== undefined && s !== 'error') stateEl.textContent = text;
        document.getElementById('lesson').dataset.state = s;
        if (s === 'waiting' || s === 'ended') $('#q').focus({ preventScroll: true });
      },
    },
  });
  player.rebuild();
  player.setState('idle');

  // Start / resume needs a click, so that speech is allowed to play.
  const overlay = $('#overlay');
  const go = $('#go');
  const fresh = !player.messages.length;
  const last = player.lastTerminal();
  go.textContent = fresh ? '▶ Սկսել դասը' : last === 'end' ? '▶ Դիտել ու հարց տալ' : '▶ Շարունակել դասը';
  overlay.hidden = false;
  if (params.get('start') && fresh) go.focus();
  go.addEventListener('click', () => {
    overlay.hidden = true;
    player.unlockAudio();
    if (fresh) player.start(`Դասի թեման՝ ${lesson.title}`);
    else if (last === 'end' || last === 'pause') player.setState(last === 'end' ? 'ended' : 'waiting');
    else player.start();
  });

  pp.addEventListener('click', () => player.setPaused(!player.paused));

  // Language: Armenian ⇄ English. The teacher continues the same lesson in the other one.
  const langBtn = $('#lang');
  const showLang = () => {
    langBtn.textContent = player.lang === 'en' ? 'EN' : 'Հայ';
    langBtn.title = player.lang === 'en' ? 'Անցնել հայերէնի' : 'Անցնել անգլերէնի';
    langBtn.setAttribute('aria-label', `Դասի լեզուն՝ ${player.lang === 'en' ? 'անգլերէն' : 'հայերէն'}. ${langBtn.title}`);
  };
  showLang();
  langBtn.addEventListener('click', () => {
    player.unlockAudio();
    player.setLang(player.lang === 'en' ? 'hy' : 'en');
    caption.textContent = '';
    showLang();
    notice(player.lang === 'en' ? 'Դասախօսը կը շարունակի անգլերէն։' : 'Դասախօսը կը շարունակի հայերէն։');
  });
  $('#prev').addEventListener('click', () => {
    if (player.state === 'teaching' && !player.paused) player.setPaused(true);
    board.show(board.viewing - 1);
  });
  $('#nextp').addEventListener('click', () => board.show(board.viewing + 1));

  $('#ask').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#q').value.trim();
    if (!q) return;
    $('#q').value = '';
    overlay.hidden = true;
    player.unlockAudio();
    caption.textContent = '';
    if (!player.messages.length) player.start(`Դասի թեման՝ ${lesson.title}\n${q}`);
    else player.ask(q);
  });

  // Voice input, where the browser supports it.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    const mic = $('#mic');
    mic.hidden = false;
    let rec = null;
    mic.addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = player.lang === 'en' ? 'en-US' : 'hy-AM';
      rec.interimResults = true;
      rec.onresult = (ev) => {
        $('#q').value = Array.from(ev.results).map((r) => r[0].transcript).join(' ');
      };
      rec.onend = () => { rec = null; mic.classList.remove('rec'); };
      rec.onerror = () => { rec = null; mic.classList.remove('rec'); };
      mic.classList.add('rec');
      if (player.state === 'teaching' && !player.paused) player.setPaused(true);
      rec.start();
    });
  }

  // Instructions drawer
  const drawer = $('#drawer');
  const toggleDrawer = (open) => {
    drawer.hidden = !open;
    $('#instr').setAttribute('aria-expanded', String(open));
    if (open) $('textarea', drawer).focus();
  };
  $('#instr').addEventListener('click', () => toggleDrawer(drawer.hidden));
  $('#dclose').addEventListener('click', () => toggleDrawer(false));
  $('#dform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    try {
      const saved = await api(`/teachers/${teacher.id}`, { method: 'PUT', body: { instructions: d.get('instructions'), rate: Number(d.get('rate')) } });
      Object.assign(teacher, saved);
      $('#dsaved').textContent = 'Պահուեց';
      setTimeout(() => { $('#dsaved').textContent = ''; }, 2500);
    } catch (err) {
      $('#dsaved').textContent = err.message;
    }
  });

  $('#full').addEventListener('click', () => {
    const el = document.getElementById('lesson');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  });

  const onKey = (e) => {
    if (e.key === 'Escape' && !drawer.hidden) toggleDrawer(false);
    if (e.key === ' ' && e.target === document.body && !pp.disabled) { e.preventDefault(); pp.click(); }
  };
  document.addEventListener('keydown', onKey);
  cleanup = () => {
    player.stop();
    document.removeEventListener('keydown', onKey);
  };
}

// ---------- router ----------
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  if (!getKey()) return renderLogin();
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query || '');
  const parts = (path || '/').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (!status) status = await api('/ping').catch((e) => { if (e.status === 401) throw e; return null; });
    if (!parts.length) await renderHome();
    else if (parts[0] === 'new') await renderTeacherForm();
    else if (parts[0] === 't' && parts[2] === 'edit') await renderTeacherForm(parts[1]);
    else if (parts[0] === 't') await renderTeacher(parts[1]);
    else if (parts[0] === 'lesson') await renderLesson(parts[1], params);
    else location.hash = '#/';
  } catch (err) {
    showError(err);
  }
}

window.addEventListener('hashchange', route);
route();
