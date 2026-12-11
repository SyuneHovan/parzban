// Պարզբան — pages and navigation (hash routes):
//   #/                 teachers
//   #/new              new teacher
//   #/t/:id            a teacher and your lessons with them
//   #/t/:id/edit       edit a teacher
//   #/lesson/:id       a lesson on the whiteboard
//   #/buy              minutes: balance, packages, payment requests
//   #/admin[/tab]      admin: requests, students, packages, settings, summary
import { api, getToken, setSession, cachedUser, ttsUrl, ApiError } from './api.js';
import { Board } from './board.js';
import { Player } from './player.js';
import { doodle, scribble } from './doodles.js';

const app = document.getElementById('app');
let me = cachedUser();
if (me) delete me.__fresh; // always re-read the balance once per visit
let status = null; // { ai, eleven }
let cleanup = null;

const SAMPLE = 'Բարեւ։ Ես քո դասախօսն եմ։ Եկ միասին հանգիստ ու պարզ սովորենք։';
const MODELS = [
  { id: 'sonnet', name: 'Sonnet — խորը, մանրամասն բացատրութիւններ' },
  { id: 'haiku', name: 'Haiku — արագ ու շատ աւելի էժան' },
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = (d) => {
  try { return new Date(d).toLocaleDateString('hy-AM', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return ''; }
};
const mins = (sec) => Math.max(0, Math.floor((Number(sec) || 0) / 60));
const money = (n, cur) => `${Number(n || 0).toLocaleString('hy-AM')} ${cur === 'AMD' ? '֏' : esc(cur)}`;
const $ = (sel, root = app) => root.querySelector(sel);

function setTitle(t) {
  document.title = t ? `${t} · Պարզբան` : 'Պարզբան — պարզ ու պատկերաւոր դասեր';
}

// ---------- theme ----------
function theme() { return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; }
function toggleTheme() {
  const next = theme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('parzban-theme', next); } catch { /* ignore */ }
  document.querySelectorAll('.theme-btn').forEach(paintThemeBtn);
}
function paintThemeBtn(b) {
  const dark = theme() === 'dark';
  b.setAttribute('aria-label', dark ? 'Լուսաւոր ռեժիմ' : 'Մուգ ռեժիմ');
  b.innerHTML = dark
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>';
}
const themeBtn = () => '<button type="button" class="icon-btn theme-btn"></button>';
function wireChrome(root = app) {
  root.querySelectorAll('.theme-btn').forEach((b) => { paintThemeBtn(b); b.addEventListener('click', toggleTheme); });
  root.querySelectorAll('[data-logout]').forEach((b) => b.addEventListener('click', logout));
}

// ---------- shell ----------
const ICON_CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

function balanceChip() {
  if (!me) return '';
  const m = mins(me.balance_seconds);
  return `<a class="chip-link ${m < 5 ? 'low' : ''}" id="balance" href="#/buy" aria-label="Մնացել է ${m} րոպէ. լիցքաւորել">${ICON_CLOCK}<span>${m} ր</span></a>`;
}

function header(back) {
  return `<header class="top">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Յետ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></a>` : ''}
    <a class="brand" href="#/"><img src="/favicon.svg" alt="" width="30" height="30"><span>Պարզբան</span></a>
    ${balanceChip()}
    ${me && me.is_admin ? '<a class="icon-btn" href="#/admin" aria-label="Կառավարում" title="Կառավարում"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg></a>' : ''}
    ${themeBtn()}
    <button type="button" class="icon-btn" data-logout aria-label="Ելք" title="Ելք"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H4"/></svg></button>
  </header>`;
}

function updateBalance(seconds) {
  if (!me) return;
  me.balance_seconds = seconds;
  setSession(getToken(), me);
  const chip = document.getElementById('balance');
  if (chip) {
    const m = mins(seconds);
    chip.querySelector('span').textContent = `${m} ր`;
    chip.classList.toggle('low', m < 5);
    chip.setAttribute('aria-label', `Մնացել է ${m} րոպէ. լիցքաւորել`);
    chip.classList.remove('bump');
    void chip.offsetWidth;
    chip.classList.add('bump');
  }
}

function logout() {
  setSession('', null);
  me = null;
  location.hash = '#/';
  route();
}
window.addEventListener('parzban:logout', () => {
  setSession('', null);
  me = null;
  renderAuth('Մուտքի ժամկէտն անցել է. մտիր նորից։');
});

function showError(err) {
  app.innerHTML = `${header('#/')}<main class="wrap narrow enter"><div class="card notice error"><h1>Ինչ-որ բան սխալ գնաց</h1><p>${esc(err.message)}</p><a class="btn" href="#/">Գլխաւոր էջ</a></div></main>`;
  wireChrome();
}

// ---------- sign in / sign up ----------
function renderAuth(message, mode = 'login') {
  setTitle(mode === 'login' ? 'Մուտք' : 'Գրանցում');
  const signup = mode === 'signup';
  app.innerHTML = `<main class="auth">
    ${doodle('bulb', { style: 'width:84px;top:9%;left:9%', delay: 0.3, cls: 'hide-sm' })}
    ${doodle('atom', { style: 'width:130px;bottom:10%;left:7%', delay: 0.7 })}
    ${doodle('triangle', { style: 'width:130px;top:12%;right:8%', delay: 0.5, cls: 'hide-sm' })}
    ${doodle('arrow', { style: 'width:150px;bottom:14%;right:9%', delay: 0.9, cls: 'hide-sm' })}
    ${doodle('star', { style: 'width:42px;top:42%;right:22%', delay: 1.2, cls: 'hide-sm' })}
    <div class="top" style="position:absolute;top:0;right:0">${themeBtn()}</div>
    <form class="card pop" id="auth" novalidate>
      <div class="brand-big">
        <img src="/favicon.svg" alt="" width="58" height="58">
        <h1>Պարզբան</h1>
        ${scribble()}
        <p class="muted" style="margin-top:10px">Դասախօսներ, որ ցանկացած թեմա բացատրում են հանգիստ ու պարզ՝ պատմելով ու միաժամանակ նկարելով։</p>
      </div>
      <div class="tabs" role="tablist">
        <button type="button" role="tab" aria-selected="${!signup}" data-mode="login">Մուտք</button>
        <button type="button" role="tab" aria-selected="${signup}" data-mode="signup">Գրանցում</button>
      </div>
      ${signup ? `<label for="a-name">Անուն</label><input id="a-name" name="name" autocomplete="name" required maxlength="80">` : ''}
      <label for="a-email">Էլ. հասցէ</label>
      <input id="a-email" name="email" type="email" autocomplete="email" required>
      <label for="a-pass">Գաղտնաբառ</label>
      <input id="a-pass" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8">
      ${signup ? '<p class="help" style="margin-top:6px">Առնուազն 8 նիշ։</p>' : ''}
      <p class="error-text" role="alert">${esc(message || '')}</p>
      <button class="btn primary" type="submit">${signup ? 'Ստեղծել հաշիւ' : 'Մտնել'}</button>
    </form>
  </main>`;
  wireChrome();
  app.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => renderAuth('', b.dataset.mode)));
  (signup ? $('#a-name') : $('#a-email')).focus();
  $('#auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type=submit]', e.target);
    btn.disabled = true;
    try {
      const r = await api(signup ? '/auth/signup' : '/auth/login', { method: 'POST', body: d });
      setSession(r.token, r.user);
      me = r.user;
      if (!location.hash || location.hash === '#') location.hash = '#/';
      route();
    } catch (err) {
      $('.error-text').textContent = err.message;
      btn.disabled = false;
    }
  });
}

function setupNotes() {
  if (!status || !me || !me.is_admin) return '';
  const notes = [];
  if (!status.ai) notes.push('Claude-ի բանալին դեռ դրուած չէ (ANTHROPIC_API_KEY)։');
  if (!status.eleven) notes.push('ElevenLabs-ի բանալին դրուած չէ. առայժմ խօսում է անվճար, բայց ռոբոտային eSpeak ձայնը։');
  if (!notes.length) return '';
  return `<div class="card notice"><strong>Կարգաւորում</strong><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
}

// ---------- teachers ----------
function teacherCard(t, i) {
  const badges = [];
  if (!t.mine) badges.push('<span class="badge accent">Պարզբանի</span>');
  else if (t.is_public) badges.push('<span class="badge ok">Բոլորին հասանելի</span>');
  badges.push(`<span class="badge">${t.lessons} դաս</span>`);
  return `<li style="--i:${i}"><a class="card teacher" href="#/t/${t.id}">
    <span class="avatar" aria-hidden="true">${esc(Array.from(t.name)[0] || '?')}</span>
    <span class="t-name">${esc(t.name)}</span>
    <span class="muted">${esc(t.subject || 'Ցանկացած թեմա')}</span>
    <span class="t-meta">${badges.join('')}</span>
  </a></li>`;
}

async function renderHome() {
  setTitle('');
  const teachers = await api('/teachers');
  const shared = teachers.filter((t) => !t.mine);
  const mine = teachers.filter((t) => t.mine);
  let i = 0;
  app.innerHTML = `${header()}<main class="wrap">
    ${doodle('bulb', { style: 'width:70px;top:30px;right:40px', delay: 0.4, cls: 'hide-sm' })}
    ${doodle('spiral', { style: 'width:54px;top:120px;right:140px', delay: 0.9, cls: 'hide-sm' })}
    <section class="hero enter">
      <h1 style="--i:0">Բարեւ, ${esc(me.name)}</h1>
      <div style="--i:1">${scribble()}</div>
      <p class="muted" style="--i:2;margin-top:14px">Ընտրիր դասախօս ու ասա, թէ ինչ ես ուզում սովորել։ Նա կը բացատրի ձայնով ու միաժամանակ կը նկարի տախտակին։</p>
    </section>
    ${setupNotes()}
    ${shared.length ? `<div class="section-title"><h2>Պարզբանի դասախօսները</h2></div>
    <ul class="grid enter">${shared.map((t) => teacherCard(t, i++)).join('')}</ul>` : ''}
    <div class="section-title"><h2>Իմ դասախօսները</h2></div>
    <ul class="grid enter">
      ${mine.map((t) => teacherCard(t, i++)).join('')}
      <li style="--i:${i}"><a class="card teacher add" href="#/new"><span class="plus" aria-hidden="true">+</span><span class="t-name">Նոր դասախօս</span><span class="muted center">Քո թեմայով ու քո ոճով</span></a></li>
    </ul>
  </main>`;
  wireChrome();
}

let voicesCache = null;
const loadVoices = () => (voicesCache ||= api('/voices').catch(() => ({ voices: [], default: '' })));

function teacherForm(t, voices) {
  const v = t || { name: '', subject: '', instructions: '', voice: voices.default, rate: -8, model: 'sonnet', is_public: false };
  const list = voices.voices.slice();
  if (v.voice && !list.some((x) => x.id === v.voice)) list.unshift({ id: v.voice, name: v.voice });
  return `<form class="card form pop" id="tform">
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

    <label for="f-model">Ուղեղը</label>
    <select id="f-model" name="model">${MODELS.map((m) => `<option value="${m.id}" ${m.id === v.model ? 'selected' : ''}>${m.name}</option>`).join('')}</select>

    <fieldset>
      <legend>Ձայն</legend>
      <div class="row">
        <select name="voice" aria-label="Ձայն">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === v.voice ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <button type="button" class="btn" id="listen">▶ Լսել</button>
      </div>
      <label for="f-rate">Խօսքի արագութիւն</label>
      <div class="row range"><span class="muted">դանդաղ</span><input id="f-rate" name="rate" type="range" min="-30" max="20" step="2" value="${Number(v.rate) || 0}"><span class="muted">արագ</span></div>
    </fieldset>

    ${me.is_admin ? `<label class="check"><input type="checkbox" name="is_public" ${v.is_public ? 'checked' : ''}> Հասանելի բոլոր աշակերտներին</label>` : ''}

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
    model: d.get('model'),
    ...(me.is_admin ? { is_public: d.get('is_public') === 'on' } : {}),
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
      $('.error-text', form).textContent = r.engine === 'espeak' ? 'Սա պահեստային eSpeak ձայնն է. ElevenLabs-ը հիմա չի աշխատում։' : '';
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
  if (t && !t.can_edit) { location.hash = `#/t/${t.id}`; return; }
  setTitle(t ? `${t.name} · խմբագրել` : 'Նոր դասախօս');
  app.innerHTML = `${header(t ? `#/t/${t.id}` : '#/')}<main class="wrap narrow">
    ${doodle('pencil', { style: 'width:120px;top:10px;right:24px', delay: 0.3, cls: 'hide-sm' })}
    <h1>${t ? `Խմբագրել՝ ${esc(t.name)}` : 'Նոր դասախօս'}</h1>
    ${teacherForm(t, voices)}
  </main>`;
  wireChrome();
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
    ${doodle('book', { style: 'width:120px;top:16px;right:20px', delay: 0.5, cls: 'hide-sm' })}
    <section class="t-head enter">
      <span class="avatar big" aria-hidden="true" style="--i:0">${esc(Array.from(t.name)[0] || '?')}</span>
      <div style="--i:1">
        <h1>${esc(t.name)}</h1>
        <p class="muted">${esc(t.subject || 'Ցանկացած թեմա')} · ${t.model === 'haiku' ? 'Haiku' : 'Sonnet'}</p>
      </div>
      ${t.can_edit ? `<a class="btn" href="#/t/${t.id}/edit" style="--i:2">Խմբագրել</a>` : ''}
    </section>

    <form class="card start pop" id="newlesson">
      <label for="topic"><h2>Նոր դաս</h2></label>
      <p class="help">Գրիր թեման կամ հարցդ, օրինակ՝ «ինչպէս են աշխատում ատոմները»։</p>
      <div class="row">
        <input id="topic" maxlength="200" placeholder="Ի՞նչ ենք այսօր սովորում">
        <button class="btn primary" type="submit">Սկսել</button>
      </div>
    </form>

    <h2>Իմ դասերը</h2>
    ${lessons.length ? `<ul class="lessons enter">${lessons.map((l, i) => `<li class="card lesson-row" style="--i:${i}">
      <a href="#/lesson/${l.id}"><span class="l-title">${esc(l.title)}</span><span class="muted">${date(l.updated_at)}</span></a>
      <button class="icon-btn" data-del="${l.id}" aria-label="Ջնջել «${esc(l.title)}» դասը"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>
    </li>`).join('')}</ul>` : '<p class="muted">Դեռ դաս չկայ. սկսիր առաջինը։</p>'}
  </main>`;
  wireChrome();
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

// ---------- minutes: balance, packages, payment requests ----------
const ORDER_STATUS = {
  pending: '<span class="badge">Սպասում է հաստատման</span>',
  approved: '<span class="badge ok">Հաստատուած</span>',
  rejected: '<span class="badge accent">Մերժուած</span>',
};

async function renderBuy() {
  setTitle('Րոպէներ');
  const shop = await api('/shop');
  me.balance_seconds = shop.balance_seconds;
  app.innerHTML = `${header('#/')}<main class="wrap narrow">
    ${doodle('star', { style: 'width:46px;top:24px;right:60px', delay: 0.5 })}
    ${doodle('wave', { style: 'width:140px;top:96px;right:24px', delay: 0.9, cls: 'hide-sm' })}
    <section class="hero enter">
      <p class="muted" style="--i:0;margin:0">Քո հաշուին մնացել է</p>
      <div class="balance-hero" style="--i:1"><span class="balance-num">${mins(shop.balance_seconds)}</span><span class="muted">րոպէ դաս</span></div>
      <p class="help" style="--i:2;margin-top:10px">Րոպէները ծախսւում են միայն այն ժամանակ, երբ դասախօսը խօսում է։</p>
    </section>

    <h2>Փաթեթներ</h2>
    ${shop.packages.length ? `<ul class="packs enter">${shop.packages.map((p, i) => `<li style="--i:${i}"><button type="button" class="card pack" data-pack="${p.id}" aria-pressed="false">
      <span class="muted">${esc(p.name)}</span>
      <span class="mins">${p.minutes} րոպէ</span>
      <span class="price">${money(p.price, p.currency)}</span>
    </button></li>`).join('')}</ul>` : '<p class="muted">Փաթեթներ դեռ չկան։</p>'}

    <form class="card pay-box" id="payform" hidden>
      <h3 id="pay-title"></h3>
      <p class="muted" style="margin:0">Ինչպէս վճարել՝</p>
      <div class="instructions">${esc(shop.instructions || 'Վճարման ձեւը դեռ նշուած չէ։')}</div>
      <label for="note">Նշում վճարման մասին</label>
      <input id="note" name="note" maxlength="500" placeholder="Օր.՝ փոխանցման համարը կամ վճարողի անունը">
      <p class="error-text" role="alert"></p>
      <div class="row end"><button class="btn primary" type="submit">Վճարել եմ, ուղարկել հայտը</button></div>
      <p class="help" style="margin-top:10px">Հաստատումից յետոյ րոպէները կ’աւելանան քո հաշուին։</p>
    </form>

    ${shop.orders.length ? `<h2 style="margin-top:32px">Իմ հայտերը</h2>
    <div class="card table-wrap"><table class="table">
      <thead><tr><th>Փաթեթ</th><th>Գին</th><th>Ամսաթիւ</th><th>Կարգավիճակ</th></tr></thead>
      <tbody>${shop.orders.map((o) => `<tr><td>${esc(o.package_name)} · ${o.minutes} ր</td><td>${money(o.price, o.currency)}</td><td>${date(o.created_at)}</td><td>${ORDER_STATUS[o.status] || esc(o.status)}</td></tr>`).join('')}</tbody>
    </table></div>` : ''}
  </main>`;
  wireChrome();
  let chosen = null;
  const form = $('#payform');
  app.querySelectorAll('[data-pack]').forEach((b) => b.addEventListener('click', () => {
    chosen = shop.packages.find((p) => String(p.id) === b.dataset.pack);
    app.querySelectorAll('[data-pack]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#pay-title').textContent = `${chosen.name} · ${chosen.minutes} րոպէ · ${money(chosen.price, chosen.currency)}`;
    form.hidden = false;
    form.classList.remove('pop');
    void form.offsetWidth;
    form.classList.add('pop');
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!chosen) return;
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    try {
      await api('/orders', { method: 'POST', body: { package_id: chosen.id, note: $('#note').value } });
      renderBuy();
    } catch (err) {
      $('.error-text', form).textContent = err.message;
      btn.disabled = false;
    }
  });
}

// ---------- admin ----------
const ADMIN_TABS = [
  ['orders', 'Հայտեր'],
  ['users', 'Աշակերտներ'],
  ['packages', 'Փաթեթներ'],
  ['settings', 'Կարգաւորումներ'],
  ['summary', 'Ամփոփում'],
];

async function renderAdmin(tab = 'orders') {
  if (!me.is_admin) { location.hash = '#/'; return; }
  if (!ADMIN_TABS.some(([k]) => k === tab)) tab = 'orders';
  setTitle('Կառավարում');
  app.innerHTML = `${header('#/')}<main class="wrap">
    <h1>Կառավարում</h1>
    <nav class="tabs" role="tablist" aria-label="Կառավարման բաժիններ">${ADMIN_TABS.map(([k, n]) => `<button type="button" role="tab" aria-selected="${k === tab}" data-tab="${k}">${n}</button>`).join('')}</nav>
    <section id="pane" class="enter"><p class="muted">Բեռնուում է…</p></section>
  </main>`;
  wireChrome();
  app.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/admin/${b.dataset.tab}`; }));
  await ADMIN[tab]($('#pane'));
}

const ADMIN = {
  async orders(pane) {
    const orders = await api('/admin/orders?status=pending');
    pane.innerHTML = orders.length ? `<div class="stack">${orders.map((o, i) => `<div class="card" style="--i:${i}">
      <div class="row wrap-row">
        <div class="grow"><strong>${esc(o.user_name)}</strong> <span class="muted">${esc(o.user_email)}</span><br>
          ${esc(o.package_name)} · <strong>${o.minutes} րոպէ</strong> · ${money(o.price, o.currency)} · <span class="muted">${date(o.created_at)}</span>
          ${o.note ? `<div class="instructions" style="margin:8px 0 0">${esc(o.note)}</div>` : ''}</div>
        <button class="btn small" data-reject="${o.id}">Մերժել</button>
        <button class="btn primary small" data-approve="${o.id}">Ստացել եմ, հաստատել</button>
      </div></div>`).join('')}</div>`
      : '<div class="card center"><p class="muted" style="margin:0">Սպասող հայտեր չկան։</p></div>';
    pane.querySelectorAll('[data-approve],[data-reject]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      const id = b.dataset.approve || b.dataset.reject;
      await api(`/admin/orders/${id}/${b.dataset.approve ? 'approve' : 'reject'}`, { method: 'POST' });
      if (b.dataset.approve) refreshMe();
      ADMIN.orders(pane);
    }));
  },

  async users(pane) {
    const users = await api('/admin/users');
    pane.innerHTML = `<div class="card table-wrap"><table class="table">
      <thead><tr><th>Աշակերտ</th><th>Մնացորդ</th><th>Օգտագործած</th><th>Աւելացնել / հանել րոպէ</th></tr></thead>
      <tbody>${users.map((u) => `<tr>
        <td><strong>${esc(u.name)}</strong>${u.is_admin ? ' <span class="badge accent">ադմին</span>' : ''}<br><span class="muted">${esc(u.email)}</span></td>
        <td>${mins(u.balance_seconds)} ր</td>
        <td>${mins(u.used_seconds)} ր</td>
        <td><form class="row" data-adjust="${u.id}"><input type="number" name="minutes" step="1" placeholder="+30 / -10" aria-label="Րոպէներ ${esc(u.name)}-ի համար" style="max-width:120px"><button class="btn small">Պահել</button></form></td>
      </tr>`).join('')}</tbody></table></div>`;
    pane.querySelectorAll('[data-adjust]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const minutes = Number(new FormData(f).get('minutes'));
      if (!minutes) return;
      await api(`/admin/users/${f.dataset.adjust}/adjust`, { method: 'POST', body: { minutes } });
      if (Number(f.dataset.adjust) === me.id) refreshMe();
      ADMIN.users(pane);
    }));
  },

  async packages(pane) {
    const packs = await api('/admin/packages');
    const row = (p = {}) => `<form class="card row wrap-row" data-pack="${p.id || ''}">
      <label class="grow" style="margin:0">Անուն<input name="name" value="${esc(p.name || '')}" required placeholder="Օր.՝ Սկսնակ"></label>
      <label style="margin:0;width:110px">Րոպէ<input name="minutes" type="number" min="1" value="${p.minutes || ''}" required></label>
      <label style="margin:0;width:130px">Գին<input name="price" type="number" min="0" value="${p.price ?? ''}" required></label>
      <label style="margin:0;width:90px">Արժոյթ<input name="currency" value="${esc(p.currency || 'AMD')}" maxlength="8"></label>
      <label class="check" style="margin:22px 0 0"><input type="checkbox" name="active" ${p.active === false ? '' : 'checked'}> Վաճառւում է</label>
      <div class="row" style="margin-top:22px">
        ${p.id ? `<button type="button" class="btn small danger" data-del="${p.id}">Ջնջել</button>` : ''}
        <button class="btn small primary">${p.id ? 'Պահել' : 'Աւելացնել'}</button>
      </div>
    </form>`;
    pane.innerHTML = `<p class="help">Գները որոշելու համար նայիր «Ամփոփում» բաժինը. այնտեղ երեւում է մէկ րոպէի իրական ծախսը։</p>
      <div class="stack">${packs.map(row).join('')}<h3 style="margin-top:12px">Նոր փաթեթ</h3>${row()}</div>`;
    pane.querySelectorAll('form[data-pack]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const d = Object.fromEntries(fd);
      d.active = fd.get('active') === 'on';
      try {
        await api(f.dataset.pack ? `/admin/packages/${f.dataset.pack}` : '/admin/packages', { method: f.dataset.pack ? 'PUT' : 'POST', body: d });
        ADMIN.packages(pane);
      } catch (err) { window.alert(err.message); }
    }));
    pane.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.confirm('Ջնջե՞լ փաթեթը։')) return;
      await api(`/admin/packages/${b.dataset.del}`, { method: 'DELETE' });
      ADMIN.packages(pane);
    }));
  },

  async settings(pane) {
    const s = await api('/admin/settings');
    pane.innerHTML = `<form class="card" id="sform">
      <label for="s-pay" style="margin-top:0">Ինչպէս վճարել (աշակերտը սա կը տեսնի փաթեթ ընտրելիս)</label>
      <textarea id="s-pay" name="payment_instructions" rows="6" placeholder="Օրինակ՝
Փոխանցիր գումարը Idram ID 123456789-ին
կամ 4355 XXXX XXXX XXXX քարտին (Անուն Ազգանուն)։
Նշումում գրիր քո էլ. հասցէն։">${esc(s.payment_instructions)}</textarea>
      <label for="s-trial">Նոր աշակերտի անվճար փորձնական րոպէներ</label>
      <input id="s-trial" name="trial_minutes" type="number" min="0" max="600" value="${s.trial_minutes}" style="max-width:160px">
      <div class="row end"><span class="ok-text" id="saved" role="status"></span><button class="btn primary">Պահել</button></div>
    </form>`;
    $('#sform', pane).addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/admin/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) });
      $('#saved', pane).textContent = 'Պահուեց';
    });
  },

  async summary(pane) {
    const u = await api('/admin/usage');
    const block = (title, p) => {
      const perMin = p.used_seconds > 0 ? (p.cost_usd / (p.used_seconds / 60)) : 0;
      const rev = p.revenue.length ? p.revenue.map((r) => money(r.total, r.currency)).join(' + ') : '—';
      return `<h2 style="margin-top:8px">${title}</h2><div class="stat-grid">
        <div class="card stat"><span class="muted">Վաճառուած</span><div class="num">${mins(p.sold_seconds)} ր</div></div>
        <div class="card stat"><span class="muted">Եկամուտ</span><div class="num">${rev}</div></div>
        <div class="card stat"><span class="muted">Դասերում ծախսուած</span><div class="num">${mins(p.used_seconds)} ր</div></div>
        <div class="card stat"><span class="muted">Claude-ի ծախսը (մօտաւոր)</span><div class="num">$${p.cost_usd.toFixed(2)}</div><span class="help">${perMin ? `≈ $${perMin.toFixed(3)} / րոպէ` : ''}</span></div>
      </div>`;
    };
    pane.innerHTML = `${block('Այս ամիս', u.month)}<div style="height:20px"></div>${block('Ամբողջ ժամանակ', u.all)}
      <p class="help" style="margin-top:16px">Claude-ի ծախսը հաշուարկւում է թոքեններից ու մօտաւոր է. իրական հաշիւը տես console.anthropic.com-ում։ ElevenLabs-ի ծախսն այստեղ չկայ։</p>`;
  },
};

async function refreshMe() {
  try {
    const u = await api('/me');
    me = { ...u, __fresh: true };
    updateBalance(u.balance_seconds);
  } catch { /* ignore */ }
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
      ${balanceChip()}
      <div class="pages" aria-label="Էջեր">
        <button class="icon-btn" id="prev" aria-label="Նախորդ էջ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
        <span id="pageno" aria-live="polite">1 / 1</span>
        <button class="icon-btn" id="nextp" aria-label="Յաջորդ էջ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
      </div>
      <button class="lang-btn" id="lang" aria-label="Դասի լեզուն"></button>
      ${teacher.can_edit ? '<button class="icon-btn" id="instr" aria-label="Հրահանգներ" aria-expanded="false" aria-controls="drawer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M4 12h16M4 18h7M17 4v4M11 16v4"/></svg></button>' : ''}
      ${themeBtn()}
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

    ${teacher.can_edit ? `<aside class="drawer" id="drawer" hidden aria-label="Դասախօսի հրահանգներ">
      <form id="dform">
        <h2>Դասախօսի հրահանգներ</h2>
        <p class="help">Փոփոխութիւնները կը գործեն դասի յաջորդ մասից։</p>
        <textarea name="instructions" rows="10" aria-label="Հրահանգներ">${esc(teacher.instructions)}</textarea>
        <label for="d-rate">Խօսքի արագութիւն</label>
        <div class="row range"><span class="muted">դանդաղ</span><input id="d-rate" name="rate" type="range" min="-30" max="20" step="2" value="${Number(teacher.rate) || 0}"><span class="muted">արագ</span></div>
        <div class="row end"><span class="ok-text" id="dsaved" role="status"></span><button type="button" class="btn" id="dclose">Փակել</button><button class="btn primary" type="submit">Պահել</button></div>
      </form>
    </aside>` : ''}
  </div>`;
  wireChrome();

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
      caption: (t) => {
        caption.textContent = t;
        caption.classList.remove('fresh');
        void caption.offsetWidth;
        if (t) caption.classList.add('fresh');
      },
      notice,
      balance: (s) => {
        updateBalance(s);
        if (s <= 0) notice('Րոպէներդ սպառուեցին. այս մասից յետոյ դասը կը կանգնի։');
      },
      error: (m, again, code) => {
        retry = again;
        stateEl.innerHTML = code === 402
          ? `${esc(m)} <a class="link" href="#/buy">Լիցքաւորել</a>`
          : `${esc(m)} <button type="button" class="link" id="retry">Կրկին փորձել</button>`;
        const r = $('#retry');
        if (r) r.addEventListener('click', () => { if (retry) retry(); });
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
        }[s];
        if (text !== undefined) stateEl.textContent = text;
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

  // Instructions drawer (only for whoever can edit this teacher)
  const drawer = $('#drawer');
  const toggleDrawer = (open) => {
    if (!drawer) return;
    drawer.hidden = !open;
    $('#instr').setAttribute('aria-expanded', String(open));
    if (open) $('textarea', drawer).focus();
  };
  if (drawer) {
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
  }

  $('#full').addEventListener('click', () => {
    const el = document.getElementById('lesson');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  });

  const onKey = (e) => {
    if (e.key === 'Escape' && drawer && !drawer.hidden) toggleDrawer(false);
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
  if (!getToken()) return renderAuth();
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query || '');
  const parts = (path || '/').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (!status) status = await api('/ping').catch(() => null);
    if (!me || !me.__fresh) {
      me = { ...(await api('/me')), __fresh: true };
      setSession(getToken(), me);
    }
    if (!parts.length) await renderHome();
    else if (parts[0] === 'new') await renderTeacherForm();
    else if (parts[0] === 't' && parts[2] === 'edit') await renderTeacherForm(parts[1]);
    else if (parts[0] === 't') await renderTeacher(parts[1]);
    else if (parts[0] === 'lesson') await renderLesson(parts[1], params);
    else if (parts[0] === 'buy') await renderBuy();
    else if (parts[0] === 'admin') await renderAdmin(parts[1]);
    else location.hash = '#/';
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return renderAuth();
    showError(err);
  }
}

window.addEventListener('hashchange', route);
route();
