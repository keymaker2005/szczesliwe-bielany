// js/gang/hud.js
// The screen of 2.0. Everything has one place and keeps it:
//   the job   a line at the top: which way, what to do, how far and where to turn; the clock at its end
//   the state three bars of one length under it (the car, the man, the police and whether they see him)
//   the map   the same height as the state, with the speed and the rounds left at its foot
//   subtitles above the thumbs; the thumbs: the stick on the left, four buttons in a square on the right
// and the title, the opening cards and the end of a job. What moves with the world (pins, pointers, hits) is
// js/gang/markers.js. The look is css/gang.css.

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const NS = 'http://www.w3.org/2000/svg';
const icon = (cls, box = '0 0 48 48') => { const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use'); s.setAttribute('viewBox', box); s.setAttribute('class', cls); s.append(u); return { svg: s, use: u }; };

function createHud({ minimap }) {
  const root = el('div', 'g-hud');
  root.id = 'gang';
  const top = el('div', 'g-top');

  const job = el('div', 'g-job'), way = icon('g-way'), words = el('div', 'g-words'), taskText = el('div', 'g-task'), detail = el('div', 'g-detail'), time = el('div', 'g-clock');
  words.append(taskText, detail); job.append(way.svg, words, time);

  const state = el('div', 'g-state');
  const bar = (name, cls) => {
    const w = el('div', `g-bar ${cls}`), t = el('div', 'g-track'), fill = el('i'), ghost = el('s');
    t.append(ghost, fill); w.append(el('b', '', name), t); state.append(w);
    return { w, fill, ghost, name: w.firstChild };
  };
  const blacha = bar('Blacha', 'g-blacha'), skora = bar('Skóra', 'g-skora'), paly = bar('Pały', 'g-paly');
  // the eye of the police at the end of their row: open and red (they see you), half shut (they look), shut (lost them)
  const eye = icon('g-eye', '0 0 64 48'); eye.svg.setAttribute('hidden', ''); paly.w.append(eye.svg);

  const map = el('div', 'g-map'), foot = el('div', 'g-foot'), speed = el('span', 'g-speed'), ammo = el('span', 'g-ammo');
  if (minimap) map.append(minimap);
  foot.append(speed, ammo); map.append(foot);
  top.append(job, state, map);

  const sub = el('div', 'g-sub'); sub.setAttribute('role', 'status'); sub.setAttribute('aria-live', 'polite');
  const fps = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').has('fps') ? el('div', 'g-fps') : null; // ?fps; otherwise the end of a job tells
  const mark = el('div', 'g-lock');
  const hurt = el('div', 'g-hurt');
  root.append(hurt, top, mark, sub);
  if (fps) root.append(fps);

  // touch: the stick is the game's own (js/touch-controls.js); the right thumb has a square of four, always in the same
  // corners: the one for faster nearest to the thumb, the shot beside it, the handbrake above, the door over the shot
  const pad = el('div', 'g-pad');
  const button = (id, label) => { const b = el('button', `g-btn g-${id}`, label); b.type = 'button'; b.dataset.act = id; pad.append(b); return b; };
  const btn = { door: button('door', 'Wysiądź'), hand: button('hand', 'Ręczny'), fire: button('fire', 'Strzał'), gas: button('gas', 'Gaz') };
  root.append(pad);

  const cover = el('div', 'g-cover');
  document.body.append(root, cover);

  let subTimer = 0, queue = [];
  const say = (who, text, s) => {
    sub.replaceChildren();
    if (who) sub.append(el('b', '', `${who}: `));
    sub.append(document.createTextNode(text));
    sub.classList.add('on');
    subTimer = s || 1.6 + text.length * 0.055;
  };
  const cache = {};
  const set = (k, v, f) => { if (cache[k] !== v) { cache[k] = v; f(v); } };
  const ch = (k, v) => { if (cache[k] === v) return false; cache[k] = v; return true; }; // true when the value is new
  const HINT = { door: 'hintdoor', fire: 'hintfire' };
  const EYES = { seen: '#m-eye-seen', search: '#m-eye-search', lost: '#m-eye-lost' };
  let fpsEl = null;
  // a bar lost something: its lost part waits a moment where it was, then catches up
  const lose = (b, was, now) => {
    b.ghost.style.transform = `scaleX(${now / 100})`;
    if (was - now < 1 || was <= 0) return;
    b.ghost.animate([{ transform: `scaleX(${was / 100})` }, { transform: `scaleX(${was / 100})`, offset: 0.4 }, { transform: `scaleX(${now / 100})` }], { duration: 900, easing: 'ease-out' });
  };
  const metres = (d) => (d < 30 ? `${Math.round(d)} m` : d < 995 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`);
  let beat = 0; // the last half minute beats every second: two names of the animation, so that it starts again each time

  return {
    root, btn, cover,
    parts: { top, job, state, map, sub },
    // a button of the phone that is worth pressing now
    hint(act, on) { if (ch(HINT[act], on)) btn[act].classList.toggle('worth', on); },
    say(who, text, s) { queue.push([who, text, s]); if (queue.length > 3) queue.splice(0, queue.length - 3); },
    now(who, text, s) { queue = []; say(who, text, s); },
    hush() { queue = []; subTimer = 0; sub.classList.remove('on'); },
    flash() { hurt.classList.remove('on'); void hurt.offsetWidth; hurt.classList.add('on'); },
    lock(x, y) { set('lock', x == null ? '' : `translate(${Math.round(x)}px, ${Math.round(y)}px)`, (v) => { mark.style.display = v ? 'block' : 'none'; if (v) mark.style.transform = v; }); },
    // Called every frame: a value is written to the screen only when it changed
    update(dt, s) {
      if (subTimer > 0) { subTimer -= dt; if (subTimer <= 0) sub.classList.remove('on'); }
      if (subTimer <= 0.05 && queue.length) say(...queue.shift());
      const bl = Math.round(s.blacha), wasBlacha = cache.blacha ?? bl, quiet = s.noise == null, sk = Math.round(quiet ? s.skora : s.noise), wasSkora = cache.skora ?? sk, pa = Math.round(s.paly);
      if (ch('blacha', bl)) { blacha.fill.style.transform = `scaleX(${bl / 100})`; blacha.w.classList.toggle('low', bl < 30); lose(blacha, wasBlacha, bl); }
      // the second bar is the man, or what the job is about: how loud the boot is, how sure they are of you
      if (ch('second', quiet ? 'Skóra' : s.noiseName)) { skora.name.textContent = cache.second; skora.w.classList.toggle('g-halas', !quiet); cache.skora = null; }
      if (ch('skora', sk)) { skora.fill.style.transform = `scaleX(${sk / 100})`; if (quiet) lose(skora, wasSkora, sk); else skora.ghost.style.transform = 'scaleX(0)'; }
      if (ch('alarm', quiet ? sk < 30 : !!s.loud)) skora.w.classList.toggle('low', cache.alarm);
      if (ch('paly', pa)) paly.fill.style.transform = `scaleX(${pa / 100})`;
      if (ch('eye', s.eye || '')) { eye.svg.toggleAttribute('hidden', !s.eye); if (s.eye) { eye.svg.dataset.s = s.eye; eye.use.setAttribute('href', EYES[s.eye]); } }
      if (ch('foot', s.onFoot)) { root.classList.toggle('foot', s.onFoot); btn.hand.hidden = s.onFoot; btn.gas.textContent = s.onFoot ? 'Bieg' : 'Gaz'; }
      if (ch('hunted', s.hunted)) root.classList.toggle('hunted', s.hunted);
      // the job
      if (ch('time', s.time)) { time.textContent = s.time; time.hidden = !s.time; if (time.classList.contains('warn')) time.style.animationName = (beat ^= 1) ? 'g-tick-a' : 'g-tick-b'; }
      if (ch('late', s.late)) time.classList.toggle('late', s.late);
      const warn = s.warn || 0;
      if (ch('warn', warn)) { time.classList.toggle('warn', warn > 0); time.style.animationName = warn ? 'g-tick-a' : ''; }
      if (ch('task', s.task)) { taskText.textContent = s.task; job.hidden = !s.task; }
      const near = s.bend === 'u' || (s.bend !== '' && s.bendAt < 130), turn = near || s.turn == null ? null : Math.round(s.turn / 4) * 4;
      const side = s.bend === 'l' ? 'lewo' : 'prawo', street = s.onto ? ` · ${s.onto}` : '';
      const text = s.bend === 'u' ? 'Zawróć' : !s.bend ? s.dist : s.bendAt > 400 ? `${s.dist} · prosto ${metres(s.bendAt)}`
        : s.bendAt > 250 ? `${s.dist} · w ${side} za ${metres(s.bendAt)}` : s.bendAt < 15 ? `Teraz w ${side}${street}` : `w ${side} za ${metres(s.bendAt)}${street}`;
      if (ch('detail', text)) { detail.textContent = text; detail.hidden = !text; }
      if (ch('way', near ? s.bend : turn == null ? '' : 'up')) { way.svg.style.display = cache.way ? '' : 'none'; way.use.setAttribute('href', cache.way === 'up' ? '#m-up' : cache.way === 'u' ? '#m-uturn' : '#m-bend'); cache.rot = null; }
      const rot = cache.way === 'up' ? `rotate(${turn}deg)` : cache.way === 'l' ? 'scaleX(-1)' : 'none';
      if (ch('rot', rot)) way.svg.style.transform = rot;
      if (ch('soon', near && s.bendAt < 60)) job.classList.toggle('soon', near && s.bendAt < 60);
      // the foot of the map
      if (ch('speed', s.speed)) speed.textContent = s.speed < 0 ? 'pieszo' : `${s.speed} km/h`;
      if (ch('clip', s.clip)) { ammo.textContent = s.clip === -2 ? '' : s.clip === -1 ? 'ładuję' : `${s.clip}/${s.clipMax}`; ammo.classList.toggle('low', s.clip >= -1 && s.clip <= 3); }
      if (ch('door', s.door)) { btn.door.hidden = !s.door; if (s.door) btn.door.textContent = s.door; }
      if (ch('fire', s.canFire)) btn.fire.hidden = !s.canFire;
      if (ch('fireword', s.fire)) btn.fire.textContent = s.fire;
      if (fps) { const f = (fpsEl ??= document.getElementById('hud-fps'))?.textContent; if (ch('fps', f)) fps.textContent = `${f} kl./s`; }
    },
    // full-screen texts; each resolves when the player goes on
    // jobs: { debt, zl, jobs: names, n: the one to go on with }; gives back the number of the job chosen
    title(touch, sound = null, story = null) {
      return new Promise((go) => {
        const b = el('button', 'g-go', 'Wsiadasz?');
        b.type = 'button';
        const keys = el('p', 'g-keys', touch
          ? 'Lewy kciuk: gałka, auto trzyma prędkość ruchu. Prawy: gaz, strzał albo radio, ręczny, drzwi. Pieszo gaz to bieg.'
          : 'WSAD jazda i chodzenie · Shift gaz i bieg · Spacja ręczny · F drzwi · lewy przycisk myszy strzał albo radio · M mapa · N dźwięk');
        // the switch for the sound: a phone has no key for it
        const ear = el('button', 'g-ear'), tell = () => { ear.textContent = `Dźwięk: ${sound.on ? 'włączony' : 'wyłączony'}`; ear.setAttribute('aria-pressed', String(sound.on)); };
        ear.type = 'button'; ear.hidden = !sound;
        if (sound) { tell(); ear.addEventListener('click', () => { sound.set(!sound.on); tell(); }); }
        const go1 = el('div', 'g-start'); go1.append(b, ear);
        // what is owed, and which job: the next one, or any other of those there are
        const list = el('div', 'g-jobs'), owed = el('p', 'g-owed'); let n = story?.n ?? 0;
        if (story) {
          const say = () => { owed.textContent = `Dług u Ryśka: ${story.zl(story.debt.owed)}`; };
          say(); list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Zlecenie');
          const picks = story.jobs.map((name, i) => { const k = el('button', '', `${i + 1}. ${name}`); k.type = 'button'; k.addEventListener('click', () => { n = i; mark(); }); list.append(k); return k; });
          const mark = () => picks.forEach((k, i) => k.setAttribute('aria-pressed', String(i === n)));
          mark();
          if (story.debt.begun) { const z = el('button', 'g-zero', 'Od zera'); z.type = 'button'; z.addEventListener('click', () => { story.debt.clear(); n = 0; mark(); say(); z.remove(); }); list.append(z); }
        }
        cover.replaceChildren(el('h1', '', 'Szczęśliwe Bielany'), el('p', 'g-motto', 'Zbrodnia trzyma ludzi krótko.'), ...(story ? [owed, list] : []), go1, keys,
          el('p', 'g-fine', 'Wersja próbna 2.0, cztery zlecenia. Przemoc i brzydkie słowa, od 16 lat. Ludzie, gangi i zdarzenia są zmyślone.'));
        cover.className = 'g-cover on title'; cover.scrollTop = 0;
        b.addEventListener('click', () => { cover.className = 'g-cover'; go(n); }, { once: true });
      });
    },
    // a word while the page loads another part of the city
    wait(text) { cover.replaceChildren(el('p', 'g-card', text)); cover.className = 'g-cover on card'; cover.scrollTop = 0; },
    // shown(i): the card is up (its voice starts); gives back how many seconds it stays by itself
    async cards(list, shown = null) {
      for (const [i, text] of list.entries()) {
        await new Promise((go) => {
          cover.replaceChildren(el('p', 'g-card', text), el('span', 'g-next', 'dalej'));
          cover.className = 'g-cover on card'; cover.scrollTop = 0;
          const born = performance.now();
          const next = (e) => {
            if (e.type === 'keydown' && !['Enter', 'Space', 'KeyF'].includes(e.code)) return;
            if (performance.now() - born < 350) return;
            clearTimeout(timer);
            window.removeEventListener('keydown', next); cover.removeEventListener('pointerup', next);
            go();
          };
          const stay = shown?.(i), timer = stay ? setTimeout(() => next({ type: 'timer' }), stay * 1000) : 0;
          window.addEventListener('keydown', next); cover.addEventListener('pointerup', next);
        });
      }
      cover.className = 'g-cover';
    },
    // next: the button to go on with, again: a second one ('' for none), menu: back to the choice of jobs, note: a word under the numbers.
    // Gives back 'next', 'again' or 'menu'
    end({ won, head, line, rows, next, again = '', menu = '', note = '' }) {
      return new Promise((go) => {
        const t = el('dl', 'g-rows'), row = el('div', 'g-start');
        for (const [k, v] of rows) t.append(el('dt', '', k), el('dd', '', v));
        for (const [text, cls, what] of [[next, 'g-go', 'next'], [again, 'g-ear', 'again'], [menu, 'g-ear', 'menu']]) {
          if (!text) continue;
          const b = el('button', cls, text); b.type = 'button';
          b.addEventListener('click', () => { cover.className = 'g-cover'; go(what); }, { once: true });
          row.append(b);
        }
        cover.replaceChildren(el('h2', won ? 'won' : 'lost', head), el('p', 'g-motto', line), t, ...(note ? [el('p', 'g-keys', note)] : []), row);
        cover.className = 'g-cover on end'; cover.scrollTop = 0;
      });
    },
  };
}

export { createHud };
