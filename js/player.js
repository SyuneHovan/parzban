// Runs a lesson: asks the teacher for the next part, then plays it step by step —
// speech and drawing together — and handles pauses and the student's questions.
import { api, ttsUrl } from './api.js';

const CONTINUE = '[Շարունակիր։]';
const RETURNED = '[Ուսանողը վերադարձաւ։ Մէկ նախադասութեամբ յիշեցրու, թէ որտեղ էինք, ու շարունակիր։]';

export function parseLine(raw) {
  let s = String(raw || '').trim();
  if (!s || s.startsWith('```')) return null;
  s = s.replace(/,\s*$/, '');
  if (!s.startsWith('{')) return null;
  try {
    const o = JSON.parse(s);
    return o && typeof o === 'object' && typeof o.t === 'string' ? o : null;
  } catch {
    return null;
  }
}

const TERMINAL = new Set(['continue', 'pause', 'end']);
// A tiny silent WAV, played on the first click to unlock audio on phones.
const SILENCE = (() => {
  const n = 400, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, str) => [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  let bin = '';
  new Uint8Array(buf).forEach((b) => { bin += String.fromCharCode(b); });
  return 'data:audio/wav;base64,' + btoa(bin);
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Player {
  constructor({ board, lesson, teacher, voiceOn, ui }) {
    this.board = board;
    this.lesson = lesson;
    this.teacher = teacher;
    this.messages = Array.isArray(lesson.messages) ? lesson.messages.slice() : [];
    this.voiceOn = voiceOn;
    this.ui = ui; // callbacks: caption(text), state(name, info), error(msg, retry), notice(msg)
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.paused = false;
    this.state = 'idle';
    this.seg = null; // segment being played
    this.next = null; // prefetched next segment
    this.voiceWarned = false;
    this.espeakWarned = false;
    this.wakers = [];
    this.lang = Player.langOf(this.messages);
  }

  // The lesson language: the latest [lang=xx] signal in the conversation.
  static langOf(messages) {
    let lang = 'hy';
    for (const m of messages) {
      if (m.role !== 'user') continue;
      const all = [...String(m.content).matchAll(/\[lang=(en|hy)\]/g)];
      if (all.length) lang = all[all.length - 1][1];
    }
    return lang;
  }

  // Switch language: the teacher continues the same lesson in the other language.
  setLang(lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    const signal = lang === 'en'
      ? '[lang=en] From now on, continue this lesson in English.'
      : '[lang=hy] Այսուհետ դասը շարունակիր հայերէն։';
    if (this.state === 'idle') { this.pendingSignal = signal; return; }
    this.ask(signal);
  }

  // ---------- history ----------
  lastTerminal() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.role !== 'assistant') return null;
      const lines = m.content.split('\n').map(parseLine).filter(Boolean);
      const t = [...lines].reverse().find((o) => TERMINAL.has(o.t));
      return t ? t.t : 'continue';
    }
    return null;
  }

  // Redraws a saved lesson instantly.
  rebuild() {
    for (const m of this.messages) {
      if (m.role !== 'assistant') continue;
      for (const raw of m.content.split('\n')) {
        const o = parseLine(raw);
        if (!o) continue;
        if (o.t === 'page') this.board.newPage(o.title, { animate: false });
        else if (o.t === 'step') this.board.draw(o.draw, { animate: false });
      }
    }
    this.board.show(this.board.pages.length - 1);
  }

  save() {
    return api(`/lessons/${this.lesson.id}`, { method: 'PUT', body: { messages: this.messages } })
      .catch((err) => this.ui.notice(`Դասը չպահուեց. ${err.message}`));
  }

  pushUser(text) {
    const last = this.messages[this.messages.length - 1];
    if (last && last.role === 'user') last.content = `${last.content}\n${text}`;
    else this.messages.push({ role: 'user', content: text });
  }

  // ---------- segments ----------
  request(messages) {
    const seg = {
      items: [],
      lines: [],
      played: [],
      terminal: null,
      done: false,
      error: null,
      controller: new AbortController(),
      messages,
    };
    const wake = () => this.wake();
    seg.promise = (async () => {
      try {
        const res = await api('/teach', {
          method: 'POST',
          body: { teacher_id: this.teacher.id, lesson_id: this.lesson.id, messages },
          raw: true,
          signal: seg.controller.signal,
        });
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        const take = (raw) => {
          const o = parseLine(raw);
          if (!o) return;
          if (o.t === 'error') { seg.error = o.message || 'Սխալ'; return; }
          if (o.t === 'balance') { if (this.ui.balance) this.ui.balance(o.seconds); return; }
          if (seg.terminal) return;
          seg.lines.push(JSON.stringify(o));
          if (TERMINAL.has(o.t)) seg.terminal = o.t;
          else if (o.t === 'page' || o.t === 'step') {
            o.raw = JSON.stringify(o);
            seg.items.push(o);
            if (seg.items.length <= 2) this.prepareAudio(o);
          }
          wake();
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            take(buf.slice(0, i));
            buf = buf.slice(i + 1);
          }
        }
        take(buf);
      } catch (err) {
        if (err.name !== 'AbortError') { seg.error = err.message; seg.status = err.status; }
      } finally {
        seg.done = true;
        wake();
      }
    })();
    return seg;
  }

  wake() {
    const w = this.wakers;
    this.wakers = [];
    w.forEach((f) => f());
  }

  waitChange() {
    return new Promise((r) => this.wakers.push(r));
  }

  // ---------- audio ----------
  prepareAudio(item) {
    if (item.audio || item.t !== 'step' || !this.voiceOn || !String(item.say || '').trim()) return;
    item.audio = ttsUrl(item.say, this.teacher.voice, this.teacher.rate, this.lang).then((r) => {
      if (r.engine === 'espeak' && !this.espeakWarned) {
        this.espeakWarned = true;
        this.ui.notice('Խօսում է պահեստային (eSpeak) ձայնը. ElevenLabs-ը հիմա չի աշխատում կամ սահմանը սպառուել է։');
      }
      return r.url;
    }).catch((err) => {
      if (!this.voiceWarned) {
        this.voiceWarned = true;
        this.ui.notice(`Ձայնը չաշխատեց, շարունակում եմ ենթագրերով. ${err.message}`);
      }
      return null;
    });
  }

  unlockAudio() {
    // Must run inside a click: lets later speech play on phones.
    try {
      this.audio.src = SILENCE;
      const p = this.audio.play();
      if (p) p.then(() => this.audio.pause()).catch(() => {});
    } catch { /* ignore */ }
  }

  async speak(item) {
    const say = String(item.say || '').trim();
    const estimate = Math.max(1400, say.length * 68 + 500);
    let url = null;
    if (say && this.voiceOn) {
      this.prepareAudio(item);
      url = await item.audio;
    }
    if (!url) return { duration: say ? estimate : 1200, play: () => this.wait(say ? estimate : 1200) };
    const a = this.audio;
    a.src = url;
    const duration = await new Promise((resolve) => {
      const done = () => resolve(Number.isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : estimate);
      a.onloadedmetadata = done;
      a.onerror = () => resolve(estimate);
      setTimeout(done, 2500);
      a.load();
    });
    return {
      duration,
      play: () => new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(); } };
        a.onended = finish;
        a.onerror = finish;
        this.stopSpeech = finish;
        a.play().catch(() => {
          // Autoplay was blocked: wait for the student to press play.
          this.setPaused(true);
          this.ui.notice('Սեղմիր ▶, որ ձայնը միանայ։');
        });
      }),
    };
  }

  // A timer that respects pause.
  async wait(ms) {
    let left = ms;
    while (left > 0 && !this.stopped) {
      if (this.paused) { await this.waitChange(); continue; }
      const t0 = performance.now();
      await Promise.race([sleep(Math.min(left, 100)), this.waitChange()]);
      left -= performance.now() - t0;
      if (this.skipCurrent) break;
    }
  }

  // ---------- controls ----------
  setPaused(p) {
    this.paused = p;
    if (p) {
      this.audio.pause();
      this.board.pause();
    } else {
      this.board.show(this.board.pages.length - 1);
      if (this.speaking && this.audio.src && this.audio.paused && !this.audio.ended) this.audio.play().catch(() => {});
      this.board.resume();
    }
    this.ui.state(this.state, { paused: p });
    this.wake();
  }

  stop() {
    this.stopped = true;
    this.audio.pause();
    this.board.finishNow();
    if (this.seg) this.seg.controller.abort();
    if (this.next) this.next.controller.abort();
    this.wake();
  }

  setState(s) {
    this.state = s;
    this.ui.state(s, { paused: this.paused });
  }

  // ---------- main loop ----------
  async start(firstUserText) {
    if (this.pendingSignal) {
      if (firstUserText) firstUserText = `${firstUserText}\n${this.pendingSignal}`;
      else this.pushUser(this.pendingSignal);
      this.pendingSignal = null;
    }
    if (firstUserText) this.pushUser(firstUserText);
    else if (!this.messages.length) return;
    else if (this.messages[this.messages.length - 1].role === 'assistant') this.pushUser(RETURNED);
    this.run(this.request(this.messages.slice()));
  }

  async ask(text) {
    const q = String(text || '').trim();
    if (!q) return;
    // Interrupt whatever is playing and keep only what the student actually heard.
    const seg = this.seg;
    this.runId = (this.runId || 0) + 1;
    this.audio.pause();
    if (this.stopSpeech) this.stopSpeech();
    this.board.finishNow();
    if (seg) seg.controller.abort();
    if (this.next) { this.next.controller.abort(); this.next = null; }
    // The step being spoken is already fully on the board now, so it counts as heard.
    if (seg && seg.current) { seg.played.push(seg.current.raw); seg.current = null; }
    if (seg && seg.played.length) {
      this.messages.push({ role: 'assistant', content: seg.played.join('\n') + '\n{"t":"pause"}' });
      this.pushUser(`[Ուսանողը ընդհատեց քեզ այստեղ։] ${q}`);
    } else {
      this.pushUser(q);
    }
    this.seg = null;
    this.paused = false;
    this.wake();
    this.save();
    this.run(this.request(this.messages.slice()));
  }

  async run(seg) {
    const id = (this.runId = (this.runId || 0) + 1);
    const alive = () => id === this.runId && !this.stopped;
    this.seg = seg;
    this.setState('thinking');

    for (;;) {
      if (!alive()) return;
      if (this.paused) { await this.waitChange(); continue; }
      const item = seg.items.shift();
      if (!item) {
        if (!seg.done) { await this.waitChange(); continue; }
        break;
      }
      seg.items.slice(0, 2).forEach((o) => this.prepareAudio(o));
      seg.current = item;
      this.setState('teaching');

      if (item.t === 'page') {
        await this.board.newPage(item.title, { duration: item.title ? 1400 : 0 });
      } else {
        this.ui.caption(item.say || '');
        const speech = await this.speak(item);
        if (!alive()) return;
        while (this.paused && alive()) await this.waitChange();
        this.speaking = true;
        const drawing = this.board.draw(item.draw, { duration: speech.duration * 0.95 });
        await Promise.all([speech.play(), drawing]);
        this.speaking = false;
      }
      if (!alive()) return;
      seg.played.push(item.raw);
      seg.current = null;
      // When the rest of this part is known, fetch the next one early so the lesson flows.
      if (seg.done && seg.terminal === 'continue' && !this.next && seg.items.length <= 2) {
        this.next = this.request([...seg.messages, { role: 'assistant', content: seg.lines.join('\n') }, { role: 'user', content: CONTINUE }]);
      }
      await this.wait(350);
    }

    if (!alive()) return;
    if (seg.error && !seg.played.length) {
      this.setState('error');
      this.ui.error(seg.error, () => this.run(this.request(seg.messages)), seg.status);
      return;
    }

    // The part is finished: record it.
    const content = seg.played.length === seg.lines.filter((l) => !TERMINAL.has(JSON.parse(l).t)).length
      ? seg.lines.join('\n')
      : seg.played.join('\n') + '\n{"t":"continue"}';
    this.messages.push({ role: 'assistant', content });
    const terminal = seg.terminal || 'continue';

    if (terminal === 'continue') {
      this.pushUser(CONTINUE);
      this.save();
      const next = this.next && this.next.messages.length === this.messages.length ? this.next : this.request(this.messages.slice());
      if (this.next && next !== this.next) this.next.controller.abort();
      this.next = null;
      this.run(next);
    } else {
      this.save();
      if (terminal === 'end') this.ui.caption('');
      this.setState(terminal === 'end' ? 'ended' : 'waiting');
    }
  }
}
