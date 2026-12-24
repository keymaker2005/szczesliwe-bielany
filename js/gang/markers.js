// js/gang/markers.js
// The marks of the situation: what the player has to grasp out of the corner of the eye at 100 km/h. Shape and
// colour first, words last. Yellow is what to do or take, blue the police, red whoever shoots at you.
//  - in the world: a big arrow over the car to get into, a pin over every gunman, the boss, the bag and the drop, a
//    pin over each patrol;
//  - on a ring round the screen: where the patrols and the shooters are, with the distance, also behind your back;
//  - reactions: where a shot or a knock came from, a hit and a kill, the stage in one or two words, the arrest
//    countdown, the reload ring; the bars, the clock and the eye of the police are the HUD's own (hud.js);
//  - the corner map: blips with a direction and a sight cone (drawBlip, called from js/city-map.js).
// No more than a few marks at a time: the candidates are ranked and only the best ones get an element. All elements are
// made once and reused; per frame only transforms and opacity change, and only when the number moved.
// Pure bits (bearing, ringSpot, dodge, ...) are exported for tests/markers.test.mjs; nothing
// here needs THREE, so the tests run without a browser.

const TAU = Math.PI * 2, DEG = 180 / Math.PI;
const wrap = (a) => a - Math.round(a / TAU) * TAU;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

const PINS = 6, EDGES = 4, HURTS = 4, CAND = 28;
const SEEN_RANGE = 95; // m, as patrol.js: how far a patrol sees you

// ---------------------------------------------------------------------------------------------- pure bits
// Angle to a point relative to where you look: 0 ahead, + to the left (the heading grows to the left), +-PI behind
const bearing = (dx, dz, yaw) => wrap(Math.atan2(dx, dz) - yaw);

// A point on the ring round the screen for a bearing: ahead is the top, behind the bottom
function ringSpot(b, cx, cy, rx, ry, out) { out.x = cx - Math.sin(b) * rx; out.y = cy - Math.cos(b) * ry; return out; }

// Moves a spot out of the rectangles of the screen furniture (bars, map, buttons): by the shortest way out, `gap` clear
// of it (the size of a pointer), and keeps it `pad` inside the screen
function dodge(out, rects, n, w, h, pad = 16, gap = 0) {
  for (let i = 0; i < n; i++) {
    const r = rects[i];
    if (out.x <= r.l || out.x >= r.r || out.y <= r.t || out.y >= r.b) continue;
    const a = out.x - r.l, b = r.r - out.x, c = out.y - r.t, d = r.b - out.y, m = Math.min(a, b, c, d);
    if (m === a) out.x = r.l - gap; else if (m === b) out.x = r.r + gap; else if (m === c) out.y = r.t - gap; else out.y = r.b + gap;
  }
  out.x = clamp(out.x, pad, w - pad); out.y = clamp(out.y, pad, h - pad);
  return out;
}

// Metres for a label: exact near, rounded far, so that the text does not change every frame
const metres = (d) => String(d < 30 ? Math.round(d) : d < 100 ? Math.round(d / 5) * 5 : Math.round(d / 10) * 10);

// The eye of the police: 'seen' (a patrol has you in sight), 'search' (they look for you), 'lost' (just got rid of
// them, for a few seconds), '' (nothing)
const LOST_SHOWN = 3;
const eyeState = (wanted, seen, lostFor) => (wanted ? (seen ? 'seen' : 'search') : lostFor < LOST_SHOWN ? 'lost' : '');

// A word in the middle of the screen (two at most) and its colour, only for what turns the job round; what to do at any
// moment stands in the line at the top
const BANNERS = {
  shake: ['ZGUB PAŁY', 'b'], fight: ['STRZELAJ', 'r'], run: ['UCIEKAJ', 'b'], wreck: ['WRAK', 'r'], late: ['PO CZASIE', 'r'], home: ['NIE TU', 'r'],
};
const bannerFor = (key) => BANNERS[key] || null;

// The reload (or any) ring made of two turning halves: p 0..1 gives the turn of the right and of the left half, in
// degrees. Only transforms, so it costs the compositor nothing.
function ringTurns(p, out) {
  const q = clamp(p, 0, 1);
  out.r = -135 + 180 * Math.min(1, q * 2);
  out.l = -135 + 180 * Math.max(0, q * 2 - 1);
  return out;
}

// World point to screen pixels with the camera's own matrices (no vectors made); out.front false behind the camera
function project(cam, x, y, z, w, h, out) {
  const v = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements;
  const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13], vz = v[2] * x + v[6] * y + v[10] * z + v[14];
  const cw = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
  out.front = cw > 0.05;
  if (!out.front) { out.x = w * 0.5; out.y = h * 0.5; return out; }
  out.x = ((p[0] * vx + p[4] * vy + p[8] * vz + p[12]) / cw * 0.5 + 0.5) * w;
  out.y = (-(p[1] * vx + p[5] * vy + p[9] * vz + p[13]) / cw * 0.5 + 0.5) * h;
  return out;
}

// ---------------------------------------------------------------------------------------------- the map blips
// Called by the city map (js/city-map.js) for every dot that carries `draw`: o = { kind, ang, range, blink, ... }.
// x, y in map pixels from the centre; edge: the blip is beyond the map and sits on its rim, scale: map pixels per metre
const BLIP = { cop: '#3d7bff', tail: '#ec3b2b', gun: '#ec3b2b', boss: '#ec3b2b', bag: '#efe04a', car: '#efe04a' };
function drawBlip(ctx, x, y, o, scale, edge, mapW) {
  const k = mapW < 150 ? 1.5 : 1.15, col = BLIP[o.kind] || '#fff';
  const on = !o.blink || Math.floor(performance.now() / 180) % 2 === 0;
  if ((o.kind === 'cop' || o.kind === 'tail') && !edge && o.range) {
    // the sight cone: where a patrol would see you
    const a = Math.atan2(Math.cos(o.ang), Math.sin(o.ang)), r = o.range * scale;
    const c = o.kind === 'tail' ? '236,59,43' : '61,123,255';
    ctx.fillStyle = `rgba(${c},${on ? 0.34 : 0.14})`;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r, a - 0.55, a + 0.55); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#000';
  if (o.kind === 'cop' || o.kind === 'tail' || o.kind === 'gun' || o.kind === 'boss') {
    // a triangle pointing where it goes (cop) or a plain one (gunman); the rim ones are bigger and outlined
    const s = (edge ? 6.2 : o.kind === 'boss' ? 6.4 : 5) * k, a = o.kind === 'cop' || o.kind === 'tail' ? Math.atan2(Math.cos(o.ang), Math.sin(o.ang)) : -Math.PI / 2;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(s + 1.6, 0); ctx.lineTo(-s * 0.8 - 1.2, s * 0.9 + 1.4); ctx.lineTo(-s * 0.8 - 1.2, -s * 0.9 - 1.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = on ? col : '#fff';
    ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(-s * 0.8, s * 0.8); ctx.lineTo(-s * 0.8, -s * 0.8); ctx.closePath(); ctx.fill();
    ctx.restore();
  } else {
    const s = (o.kind === 'bag' ? 4.6 : 3.8) * k;
    ctx.fillRect(x - s - 1.4, y - s - 1.4, 2 * s + 2.8, 2 * s + 2.8);
    ctx.fillStyle = col; ctx.fillRect(x - s, y - s, 2 * s, 2 * s);
  }
}

// ---------------------------------------------------------------------------------------------- the elements
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const NS = 'http://www.w3.org/2000/svg';
function icon(name, cls = 'm-ico') {
  const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
  s.setAttribute('class', cls); s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', `#m-${name}`); s.append(u);
  return { svg: s, use: u };
}
// One sprite for all the shapes; they take the colour of the element they are in
const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<symbol id="m-down" viewBox="0 0 48 48"><path d="M13 3h22v18h11L24 45 2 21h11z"/></symbol>
<symbol id="m-tri" viewBox="0 0 48 48"><path d="M3 7h42L24 44z"/></symbol>
<symbol id="m-boss" viewBox="0 0 48 48"><path d="M2 4l10 9 12-11 12 11 10-9-3 21L24 46 5 25z"/></symbol>
<symbol id="m-up" viewBox="0 0 48 48"><path d="M24 3l21 42-21-11L3 45z"/></symbol>
<symbol id="m-coin" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20"/><text x="24" y="31" text-anchor="middle" font-family="Arial Black,Impact,sans-serif" font-size="20" fill="#111" stroke="none">zł</text></symbol>
<symbol id="m-x" viewBox="0 0 48 48"><path d="M3 12L12 3l12 12L36 3l9 9-12 12 12 12-9 9-12-12-12 12-9-9 12-12z"/></symbol>
<symbol id="m-wedge" viewBox="0 0 48 48"><path d="M2 3h44L24 45z"/></symbol>
<symbol id="m-uturn" viewBox="0 0 48 48"><path d="M10 46V20C10 9 17 3 26 3s16 6 16 17v8h6L35 44 22 28h6v-8c0-3-1-5-2-5s-2 2-2 5v26z"/></symbol>
<symbol id="m-bend" viewBox="0 0 48 48"><path d="M13 46V25c0-6 4-10 10-10h6V6l15 14-15 14v-9h-6c-1 0-2 1-2 2v19z"/></symbol>
<symbol id="m-eye-seen" viewBox="0 0 64 48"><path d="M2 24C14 6 50 6 62 24 50 42 14 42 2 24z"/><circle cx="32" cy="24" r="10" fill="#111" stroke="none"/><circle cx="35" cy="21" r="3" fill="#fff" stroke="none"/></symbol>
<symbol id="m-eye-search" viewBox="0 0 64 48"><path d="M2 24C14 6 50 6 62 24 50 42 14 42 2 24z"/><circle cx="40" cy="29" r="8" fill="#111" stroke="none"/><path d="M2 24C14 6 50 6 62 24z" fill="#1b1b1b" stroke="none"/></symbol>
<symbol id="m-eye-lost" viewBox="0 0 64 48"><path d="M3 19C20 38 44 38 61 19c-3 11-14 22-29 22S6 30 3 19z"/></symbol>
<symbol id="m-car" viewBox="0 0 64 48"><path d="M2 32v-9c0-2 1-4 3-4l8-2 8-10h22l9 10 8 2c2 1 3 2 3 4v9z"/><circle cx="17" cy="33" r="7" fill="#111"/><circle cx="48" cy="33" r="7" fill="#111"/></symbol>
</defs></svg>`;

// A ring that fills up with a turn of two halves (see ringTurns): { el, set(p) }
function progressRing(cls) {
  const root = el('div', `m-pr ${cls}`);
  const half = (side) => { const h = el('div', `h ${side}`), c = el('i'); h.append(c); root.append(h); return c; };
  const right = half('r'), left = half('l');
  let last = -1;
  const t = { r: 0, l: 0 };
  return {
    el: root,
    set(p) {
      const q = Math.round(clamp(p, 0, 1) * 60); // 60 steps are enough to look smooth
      if (q === last) return;
      last = q; ringTurns(q / 60, t);
      right.style.transform = `rotate(${t.r}deg)`; left.style.transform = `rotate(${t.l}deg)`;
    },
  };
}

function createMarkers({ hud, surfaceY = null, camera }) {
  const root = hud.root;
  const sprite = el('div'); sprite.innerHTML = SPRITE;
  const layer = el('div', 'm-layer');
  layer.append(sprite.firstChild);
  root.prepend(layer);

  // ---- pins in the world
  const pins = Array.from({ length: PINS }, () => {
    const w = el('div', 'm-pin'), ic = icon('down'), lab = el('span', 'm-lab'), key = el('span', 'm-key', 'F');
    w.append(ic.svg, lab, key); w.hidden = true; layer.append(w);
    return { w, ic, lab, key, kind: '', on: false, x: -1, y: -1, s: 0, seen: false, text: '', chip: false };
  });
  // ---- pointers on the ring
  const edges = Array.from({ length: EDGES }, () => {
    const w = el('div', 'm-edge'), ic = icon('up'), lab = el('span', 'm-lab');
    w.append(ic.svg, lab); w.hidden = true; layer.append(w);
    return { w, ic, lab, kind: '', on: false, x: -1, y: -1, rot: 999, seen: false, text: '' };
  });
  // ---- where it hurt from
  const hurts = Array.from({ length: HURTS }, () => {
    const w = el('div', 'm-hurt'), ic = icon('wedge');
    w.append(ic.svg); w.hidden = true; layer.append(w);
    return { w, ic, on: false, x: 0, z: 0, life: 0, rot: 999, px: -1, py: -1, anim: null };
  });
  // ---- hit / kill, the stage, the arrest, the reload, the turn
  const xmark = el('div', 'm-xmark'); xmark.append(icon('x').svg); xmark.hidden = true;
  const banner = el('div', 'm-banner'), bannerText = el('span'); banner.append(bannerText); banner.hidden = true;
  const hold = el('div', 'm-hold'), holdRing = el('i', 'm-holdring'), holdText = el('span', '', 'RUSZAJ'); hold.append(holdRing, holdText); hold.hidden = true;
  const reload = progressRing('m-reload'); reload.el.hidden = true;
  layer.append(xmark, banner, hold, reload.el);

  // ---- state
  const W = { w: innerWidth, h: innerHeight };
  const rects = Array.from({ length: 12 }, () => ({ l: 0, r: 0, t: 0, b: 0 }));
  let nRects = 0, rectsAt = -9;
  const cand = Array.from({ length: CAND }, () => ({ kind: '', x: 0, y: 0, z: 0, pri: 0, d: 0, seen: false, key: false, edge: false, boss: false, sx: 0, sy: 0, front: false, used: false }));
  let nCand = 0;
  const pr = { x: 0, y: 0, front: false }, spot = { x: 0, y: 0 };
  let car = null, carsAt = 0; // the nearest car to take, when yours is done for
  const spotAt = { x: 0, z: 0 }, copy = (n) => { if (!n) return null; spotAt.x = n.x; spotAt.z = n.z; return spotAt; };
  const dots = [];
  const st = { stage: '', wanted: 0, wreck: false, late: false, lostFor: 99 };
  let bannerAnim = null, xAnim = null, seenAt = -9, curDoor = null, dn = 0;
  const doorKey = (x, z) => curDoor !== null && curDoor.x != null && Math.hypot(curDoor.x - x, curDoor.z - z) < 1.5;

  function furniture() {
    const mine = hud.parts;
    // on an upright phone the three panels at the top are one block, or a mark pushed out of one lands on the next
    const list = [...(W.w < W.h ? [mine.top] : [mine.job, mine.state, mine.map]), mine.sub, hud.btn.door, hud.btn.fire, hud.btn.hand, hud.btn.gas, document.getElementById('touch-stick')];
    nRects = 0;
    for (const e of list) {
      if (!e || e.hidden) continue;
      const b = e.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || nRects >= rects.length) continue;
      const r = rects[nRects++];
      r.l = b.left - 8; r.r = b.right + 8; r.t = b.top - 8; r.b = b.bottom + 8;
    }
  }
  const resize = () => { W.w = innerWidth; W.h = innerHeight; rectsAt = -9; };
  addEventListener('resize', resize);
  const motion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- one-shot reactions
  function showBanner(key) {
    const b = bannerFor(key);
    if (!b) return;
    bannerText.textContent = b[0];
    banner.className = `m-banner t-${b[1]}`;
    banner.hidden = false;
    bannerAnim?.cancel();
    bannerAnim = banner.animate(motion
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [{ opacity: 0, transform: 'translateX(-50%) scale(1.9)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.12 }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.82 }, { opacity: 0, transform: 'translateX(-50%) scale(0.94)' }],
      { duration: 1200, easing: 'ease-out' });
    bannerAnim.onfinish = () => { banner.hidden = true; };
  }

  function hurtFrom(x, z, by) {
    let h = hurts.find((q) => !q.on) || hurts.reduce((a, b) => (a.life < b.life ? a : b));
    h.on = true; h.x = x; h.z = z; h.life = 1; h.rot = 999; h.px = -1;
    h.w.className = `m-hurt by-${by}`; h.w.hidden = false;
    h.anim?.cancel();
    h.anim = h.w.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: 1000 });
    h.anim.onfinish = () => { h.on = false; h.w.hidden = true; };
  }

  function mark(kind, x, y, z) {
    project(camera(), x, y, z, W.w, W.h, pr);
    if (!pr.front) return;
    xmark.className = `m-xmark ${kind}`;
    xmark.style.transform = `translate(${Math.round(clamp(pr.x, 30, W.w - 30))}px, ${Math.round(clamp(pr.y, 30, W.h - 30))}px)`;
    xmark.hidden = false;
    xAnim?.cancel();
    xAnim = xmark.animate(kind === 'kill'
      ? [{ opacity: 1, scale: 2.2 }, { opacity: 1, scale: 1, offset: 0.2 }, { opacity: 1, scale: 1, offset: 0.65 }, { opacity: 0, scale: 1.1 }]
      : [{ opacity: 1, scale: 1.7 }, { opacity: 1, scale: 1, offset: 0.25 }, { opacity: 0, scale: 0.9 }], { duration: kind === 'kill' ? 700 : 300 });
    xAnim.onfinish = () => { xmark.hidden = true; };
  }

  // The public way in for the rest of the game: markers.event('hurt', { x, z, by }) and so on
  //   hurt   { x, z, by: 'shot' | 'crash' | 'cop' }  the direction a shot or a knock came from
  //   hit    { x, y, z }                             a shot of yours landed
  //   kill   { x, y, z }                             somebody went down
  //   banner { key }                                 a word in the middle (see BANNERS)
  function event(kind, d) {
    if (kind === 'hurt') { if (d.x != null) hurtFrom(d.x, d.z, d.by || 'shot'); } else if (kind === 'hit') mark('hit', d.x, d.y, d.z);
    else if (kind === 'kill') mark('kill', d.x, d.y, d.z);
    else if (kind === 'banner') showBanner(d.key);
  }

  // ---- per frame
  const place = (o, x, y, s, rot, text) => {
    if (x !== o.x || y !== o.y || s !== o.s) { o.x = x; o.y = y; o.s = s; o.w.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`; }
    if (rot != null && rot !== o.rot) { o.rot = rot; o.ic.svg.style.transform = `rotate(${rot}deg)`; }
    if (text != null && text !== o.text) { o.text = text; o.lab.textContent = text; }
  };
  const show = (o, on) => { if (o.on !== on) { o.on = on; o.w.hidden = !on; } };
  const kindOf = (o, kind, name) => { if (o.kind !== kind) { o.kind = kind; o.w.dataset.k = kind; o.ic.use.setAttribute('href', `#m-${name}`); } };
  const blink = (o, on) => { if (o.seen !== on) { o.seen = on; o.w.classList.toggle('seen', on); } };

  function add(kind, x, y, z, pri, seen = false, edge = false, key = false, boss = false) {
    if (nCand >= CAND) return;
    const c = cand[nCand++];
    c.kind = kind; c.x = x; c.y = y; c.z = z; c.pri = pri; c.seen = seen; c.edge = edge; c.key = key; c.boss = boss; c.used = false;
  }

  function update(dt, g, law, task, door, reloadFrac) {
    const over = g.stage === 'over', now = g.played, cam = camera();
    if (now - rectsAt > 0.6) { rectsAt = now; furniture(); }
    const me = g.me, mx = me.position.x, mz = me.position.z, my = me.position.y;
    const foot = !g.inCar, yaw = Math.atan2(-cam.matrixWorld.elements[8], -cam.matrixWorld.elements[10]);
    const wanted = over ? 0 : g.heat.wanted;

    // the stage in a word, the police arriving, the wreck, the clock running out
    if (g.stage !== st.stage) { st.stage = g.stage; if (!over) showBanner(g.stage); }
    if (wanted && !st.wanted && g.stage !== 'shake' && !over && g.stage !== 'getin') showBanner('run');
    st.wanted = wanted;
    const wreck = g.blacha <= 0;
    if (wreck && !st.wreck && !over) showBanner('wreck');
    st.wreck = wreck;
    if (g.left0 < 0 && !st.late && g.stage === 'drive') showBanner('late');
    st.late = g.left0 < 0;
    st.lostFor = wanted ? 0 : st.lostFor + dt;
    if (law.seen) seenAt = now;
    api.eye = over ? '' : eyeState(wanted, law.seen || now - seenAt < 0.8, st.lostFor);

    // ---- candidates
    nCand = 0;
    if (!over) {
      if (foot) {
        if (now - carsAt > 0.25) { carsAt = now; car = g.blacha <= 0 && !g.prize && g.stage !== 'fight' ? copy(g.carNear(60)) : null; }
      }
      curDoor = door;
      // the car to get into: yours, or the one the job is about while you are not in it
      if ((g.prize ? !g.inPrize : foot && g.blacha > 0) && (g.stage === 'getin' || g.stage === 'drive' || g.stage === 'shake')) {
        const c = g.job.target(g);
        add('car', c.x, c.y + 2.5, c.z, 85, false, false, doorKey(c.x, c.z));
      } else if (g.stage === 'open') {
        if (!(g.openedAt > 0)) { const c = foot ? g.bootAt() : g.car.position; add('car', c.x, c.y + 2.1, c.z, 85, false, false, !!door); }
      } else if (foot && g.blacha <= 0 && !g.prize && g.stage !== 'talk' && g.stage !== 'fight' && g.stage !== 'loot') {
        if (car) add('car', car.x, (surfaceY ? surfaceY(car.x, car.z) : 0) + 2.4, car.z, 80, false, false, doorKey(car.x, car.z));
      } else if (!foot && door && g.blacha <= 0) add('car', g.car.position.x, g.car.position.y + 2.5, g.car.position.z, 85, false, false, true);
      else if (!foot && door && (g.stage === 'talk' || g.stage === 'loot')) add('car', g.car.position.x, g.car.position.y + 2.5, g.car.position.z, 85, false, false, true);
      for (const p of g.patrols.list) if (p.active && !p.down && (!p.post || Math.hypot(p.position.x - mx, p.position.z - mz) < 200)) add('cop', p.position.x, p.position.y + 2.5, p.position.z, p.seen ? 95 : 70, p.seen && !p.post, !p.post);
      if (g.trail?.on) for (const p of g.tails.hunting) add('tail', p.position.x, p.position.y + 2.5, p.position.z, p.seen ? 96 : 72, p.seen, true);
      for (const q of g.people.list) {
        if (!q.active || q.dead || q.kind !== 'gun') continue;
        const d = Math.hypot(q.x - mx, q.z - mz);
        if (!q.fight && d > 130) continue;
        add(q.boss ? 'boss' : 'gun', q.x, (surfaceY ? surfaceY(q.x, q.z) : 0) + (q.boss ? 3.3 : 2.6), q.z, q.fight && q.seen ? 100 : q.boss ? 60 : q.fight ? 55 : 30, q.fight && q.seen, q.fight && q.seen);
      }
      if (g.stage === 'loot' && g.bag.position.y > -10) add('bag', g.bag.position.x, g.bag.position.y + 1.6, g.bag.position.z, 90);
      if (task.x != null && task.far === true && (g.stage === 'drive' || g.stage === 'shake')) {
        const d = Math.hypot(task.x - mx, task.z - mz);
        if (d < 260) add('goal', task.x, 14, task.z, 40);
      }
      if (g.stage === 'talk' && task.x != null) add('goal', task.x, 4.2, task.z, 55); // (the way there is the arrow in the line at the top)
    }
    // project and rank; the best get the pins, those out of view the pointers on the ring
    for (let i = 0; i < nCand; i++) { const c = cand[i]; c.d = Math.hypot(c.x - mx, c.z - mz); project(cam, c.x, c.y, c.z, W.w, W.h, pr); c.front = pr.front; c.sx = pr.x; c.sy = pr.y; }
    let pi = 0, ei = 0;
    const cx = W.w * 0.5, cy = W.h * 0.47, rx = W.w * 0.4, ry = W.h * 0.4;
    for (let n = 0; n < nCand; n++) {
      let best = -1, bp = -1;
      for (let i = 0; i < nCand; i++) if (!cand[i].used && cand[i].pri - cand[i].d * 0.01 > bp) { bp = cand[i].pri - cand[i].d * 0.01; best = i; }
      if (best < 0) break;
      const c = cand[best]; c.used = true;
      const inside = c.front && c.sx > 28 && c.sx < W.w - 28 && c.sy > 40 && c.sy < W.h - 28;
      if (inside) {
        if (pi >= PINS) continue;
        // a crowd of the same kind gets one pin (a group of gunmen at the drop, two cars side by side)
        let twin = false;
        for (let i = 0; i < pi; i++) if (pins[i].kind === c.kind && Math.abs(pins[i].x - c.sx) < 44 && Math.abs(pins[i].y - c.sy) < 48) { twin = true; break; }
        if (twin) continue;
        const p = pins[pi++];
        const name = c.kind === 'car' ? 'down' : c.kind === 'cop' || c.kind === 'tail' || c.kind === 'gun' ? 'tri' : c.kind === 'boss' ? 'boss' : c.kind === 'bag' ? 'coin' : 'down';
        kindOf(p, c.kind, name);
        const s = c.kind === 'car' || c.kind === 'bag' ? clamp(1.5 - c.d / 90, 0.85, 1.3) : clamp(1.35 - c.d / 140, 0.62, 1.15);
        place(p, Math.round(c.sx), Math.round(c.sy), Math.round(s * 20) / 20, null, c.kind === 'goal' ? metres(c.d) : '');
        blink(p, c.seen);
        if (p.chip !== c.key) { p.chip = c.key; p.w.classList.toggle('chip', c.key); }
        show(p, true);
      } else if (c.edge && ei < EDGES) {
        const o = edges[ei++], b = bearing(c.x - mx, c.z - mz, yaw);
        ringSpot(b, cx, cy, rx, ry, spot); dodge(spot, rects, nRects, W.w, W.h, 26, 22);
        kindOf(o, c.kind, 'up');
        place(o, Math.round(spot.x), Math.round(spot.y), 1, Math.round(-b * DEG / 3) * 3, metres(c.d));
        blink(o, c.seen);
        show(o, true);
      }
    }
    for (let i = pi; i < PINS; i++) show(pins[i], false);
    for (let i = ei; i < EDGES; i++) show(edges[i], false);

    // ---- where it hurt from
    for (const h of hurts) {
      if (!h.on) continue;
      const b = bearing(h.x - mx, h.z - mz, yaw), rot = Math.round(-b * DEG / 4) * 4;
      ringSpot(b, cx, cy, rx * 0.5, ry * 0.5, spot); dodge(spot, rects, nRects, W.w, W.h, 26, 22);
      const x = Math.round(spot.x), y = Math.round(spot.y);
      if (x !== h.px || y !== h.py) { h.px = x; h.py = y; h.w.style.transform = `translate3d(${x}px, ${y}px, 0)`; }
      if (rot !== h.rot) { h.rot = rot; h.ic.svg.style.transform = `rotate(${rot}deg)`; }
    }

    // ---- the arrest: a ring that shrinks round you and one word
    const holding = !over && wanted && law.holding > 0.12;
    if (holding) {
      project(cam, mx, my + 1, mz, W.w, W.h, pr);
      const k = 1 - 0.7 * clamp(law.holding, 0, 1), x = Math.round(pr.front ? pr.x : cx), y = Math.round(pr.front ? pr.y : cy);
      holdRing.style.transform = `scale(${Math.round(k * 50) / 50})`;
      if (hold.dataset.x !== `${x},${y}`) { hold.dataset.x = `${x},${y}`; hold.style.transform = `translate(${x}px, ${y}px)`; }
    }
    if (hold.hidden === holding) hold.hidden = !holding;

    // ---- the reload ring round the player
    const rl = reloadFrac >= 0 && !over;
    if (rl) {
      project(cam, mx, my + 1.2, mz, W.w, W.h, pr);
      reload.set(reloadFrac);
      const x = Math.round(pr.front ? pr.x : cx), y = Math.round(pr.front ? pr.y : cy);
      if (reload.el.dataset.x !== `${x},${y}`) { reload.el.dataset.x = `${x},${y}`; reload.el.style.transform = `translate(${x}px, ${y}px)`; }
    }
    if (reload.el.hidden === rl) reload.el.hidden = !rl;

    // ---- the next turn, for the line of the job at the top (hud.js): js/gang/pilot.js
    const next = (g.stage === 'drive' || g.stage === 'shake') && task.far && !foot && !over ? g.pilot.next : null;
    api.bend = next ? (next.side > 0 ? 'l' : next.side < 0 ? 'r' : 'u') : '';
    api.bendAt = next ? next.distance : 0;
    // the buttons of a phone light up for what is worth pressing now
    hud.hint('door', !!door && !(g.prize && foot && door.kind !== 'zlecenie' && door.kind !== 'bagaznik' && !g.prizeLeft) && !!(g.stage === 'getin' || g.blacha <= 0 || g.stage === 'talk' || g.stage === 'loot' || g.stage === 'open' || foot));
    hud.hint('fire', !over && (g.trunk ? g.trunk.noise > 40 && g.trunk.wait <= 0 : !!g.target && g.stage !== 'talk'));
  }

  // The blips for the corner map: patrols with where they look, gunmen, the bag, cars to take
  function listDots(g) {
    dn = 0;
    if (g.stage !== 'over') {
      for (const p of g.patrols.list) if (p.active && !p.down && (!p.post || Math.hypot(p.position.x - g.me.position.x, p.position.z - g.me.position.z) < 260)) put('cop', p.position.x, p.position.z, p.heading, p.post ? 42 : SEEN_RANGE, p.seen && !p.post);
      if (g.trail?.on) for (const p of g.tails.hunting) put('tail', p.position.x, p.position.z, p.heading, 88, p.seen);
      for (const q of g.people.list) if (q.active && !q.dead && q.kind === 'gun' && (q.fight || Math.hypot(q.x - g.me.position.x, q.z - g.me.position.z) < 160)) put(q.boss ? 'boss' : 'gun', q.x, q.z, 0, 0, q.fight && q.seen);
      if (g.stage === 'loot' && g.bag.position.y > -10) put('bag', g.bag.position.x, g.bag.position.z);
      if (g.prize) { if (!g.inPrize) { const c = g.prizeAt(); put('car', c.x, c.z); } } else if (!g.inCar && g.blacha <= 0) { if (car) put('car', car.x, car.z); }
      else if (!g.inCar && g.stage !== 'fight') put('car', g.car.position.x, g.car.position.z);
    }
    dots.length = dn;
    return dots;
  }
  function put(kind, x, z, ang = 0, range = 0, blinkOn = false) {
    const o = dots[dn] ??= { x: 0, z: 0, color: '#fff', name: '', kind: '', ang: 0, range: 0, blink: false, draw: drawBlip };
    o.x = x; o.z = z; o.kind = kind; o.color = BLIP[kind] || '#fff'; o.ang = ang; o.range = range; o.blink = blinkOn; dn++;
  }

  function reset() {
    st.stage = ''; st.wanted = 0; st.wreck = false; st.late = false; st.lostFor = 99;
    bannerAnim?.cancel(); xAnim?.cancel(); banner.hidden = true; xmark.hidden = true;
    for (const h of hurts) { h.anim?.cancel(); h.on = false; h.w.hidden = true; }
    for (const p of pins) show(p, false);
    for (const e of edges) show(e, false);
    hold.hidden = true; reload.el.hidden = true; car = null; nCand = 0; api.eye = '';
    seenAt = -9; rectsAt = -9; carsAt = 0; curDoor = null; // the clock of a new job starts from nought
  }

  const api = { get car() { return car; }, event, update, dots: listDots, reset, eye: '', bend: '', bendAt: 0, layer, furniture: () => rects.slice(0, nRects).map((r) => [r.l, r.t, r.r, r.b].map(Math.round)) };
  return api;
}

export { createMarkers, drawBlip, bearing, ringSpot, dodge, metres, eyeState, bannerFor, BANNERS, ringTurns, project, SEEN_RANGE, LOST_SHOWN };
