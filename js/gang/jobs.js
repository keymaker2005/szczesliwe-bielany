// js/gang/jobs.js
// The jobs, one after another. index.js runs the world (driving, stealing, shooting, patrols, the screen); a job says
// where it goes, what is to be done at every stage, what Rysiek has to say about it and what it pays.
// The stages are shared, so that everything that hangs on them (marks, patrols, the clock) works in every job:
//   getin   to the car the job is about      drive   on the way, against the clock
//   shake   there, but with the police behind   talk, fight, loot   the end of the first job   open   of the third
// g is the Gang (index.js). Nothing here draws or needs THREE.

import { JOB, JOB2, JOB3, JOB4, Trunk, Trail, TRAIL, suspects, payFor, payForCar, payForTrunk, payForHome } from './rules.js';

const away = (g, p) => Math.hypot(g.me.position.x - p.x, g.me.position.z - p.z);

// What every job against the clock has in common
function clock(g, tooLate) {
  if (g.left0 < 60) g.once('minute', () => g.voices.say('r_minuta'));
  if (g.left0 < 30) g.once('half', () => g.voices.say('r_pol_minuty'));
  if (g.left0 < 11) g.once('ten', () => g.voices.say('r_dziesiec'));
  if (g.left0 < 0) g.once('late', () => { g.voices.say('r_po_czasie'); g.log('spoznienie'); });
  if (g.left0 < -90) { g.fail('Po czasie.', tooLate, 'czas'); return true; }
  return false;
}
const done = (g) => (g.wayAll ? 1 - (g.way?.length ?? g.wayAll) / g.wayAll : 0);

const threeMinutes = {
  ...JOB,
  name: 'Trzy minuty',
  cards: ['r_karta1', 'r_karta2', 'r_karta3'], first: 'r_auto',
  goalName: 'Nocznickiego',
  goal: JOB.drop,

  reset(g) {
    // the people who wait for the parcel
    [[0, 0, true], [3.4, 1.6], [-2.6, 2.8], [1.2, 5.2]].forEach(([x, z, boss]) => { const p = g.people.add('gun', JOB.drop.x + x, JOB.drop.z + z, Math.PI * 0.75); if (p) p.boss = !!boss; });
  },
  begin(g) { g.voices.say('r_auto'); },
  took(g) { if (g.stage === 'getin') g.setOff('r_start'); }, // any car will do
  target: (g) => g.car.position,

  story(g, dt) {
    const d = away(g, JOB.drop);
    if (g.stage === 'drive') {
      const w = done(g);
      if (w > JOB.patrolAt) g.once('patrol', () => { g.heat.raise(46); g.spawnPatrol(true); g.voices.say('r_ogon'); g.log('patrol'); });
      if (w > 0.72) g.once('close', () => g.voices.say('r_blisko'));
      if (w > 0.5) g.once('middle', () => g.voices.say('r_polowa'));
      if (clock(g, 'r_koniec_czas')) return;
      if (d < 26) { if (g.heat.wanted) g.shake('r_bez_pal'); else g.arrive(); }
    } else if (g.stage === 'shake') {
      if (!g.heat.wanted) { g.once('clean', () => g.voices.say('r_czysto')); if (d < 26) g.arrive(); }
    } else if (g.stage === 'talk') {
      const boss = g.people.list.find((p) => p.active && p.boss && !p.dead), me = g.me.position;
      if (boss) for (const p of g.people.guns) p.heading = Math.atan2(me.x - p.x, me.z - p.z);
      if (boss && !g.inCar && Math.hypot(me.x - boss.x, me.z - boss.z) < 7) {
        g.once('boss', () => { g.voices.say('o_kasy_nie_ma', { distance: 2 }); g.fightAt = g.voices.length('o_kasy_nie_ma') + 0.2; });
      }
      if (g.fightAt > 0) { g.fightAt -= dt; if (g.fightAt <= 0) g.startFight(); }
    } else if (g.stage === 'loot') {
      if (!g.inCar && away(g, g.bag.position) < 1.7) { g.bag.position.y = -50; g.win(); }
    }
  },

  task(g) {
    const go = { x: JOB.drop.x, z: JOB.drop.z };
    switch (g.stage) {
      case 'getin': return { text: g.touch.available ? 'Wsiądź do auta' : 'Wsiądź do auta (F)', ...g.car.position };
      case 'drive': return !g.inCar ? { text: g.blacha > 0 ? 'Wracaj do auta' : 'Znajdź inne auto', x: g.blacha > 0 ? g.car.position.x : null, z: g.car.position.z }
        : g.blacha <= 0 ? { text: 'Wysiądź i znajdź inne auto', x: null } : { text: 'Zawieź paczkę na Młociny', ...go, far: true };
      case 'shake': return g.heat.wanted ? { text: 'Zgub pały', x: null } : { text: 'Wróć z paczką', ...go, far: true };
      case 'talk': return { text: g.inCar ? 'Wysiądź i oddaj paczkę' : 'Oddaj paczkę', ...go };
      case 'fight': return { text: `Zostało ich: ${g.people.guns.length}`, x: null };
      case 'loot': return { text: g.inCar ? 'Wysiądź i zabierz kasę' : 'Zabierz kasę', x: g.bag.position.x, z: g.bag.position.z };
      default: return { text: '', x: null };
    }
  },

  pay: (g) => payFor({ late: -g.left0, blacha: g.blacha }),
  won: (g) => (g.left0 < 0 ? 'r_wygrana_pozno' : g.blacha < 35 ? 'r_wygrana_zlom' : 'r_wygrana'),
};

// Somebody else's car, and not a scratch on it. The police ram, so this one is about not being caught up with
const notYours = {
  ...JOB2,
  name: 'Cudzy wóz',
  cards: ['c_karta1', 'c_karta2', 'c_karta3'], first: 'c_szukaj',
  goalName: 'Garaż, Barcicka',
  goal: JOB2.garage,

  reset(g) { g.setPrize(JOB2.car); },
  begin(g) { g.voices.say('c_szukaj'); },
  took(g, prize) {
    if (g.stage !== 'getin') return;
    if (!prize) { g.voices.say('c_nie_to'); return; }
    g.setOff(null);
    g.voices.say('c_mam');
    g.wokenAt = 2.6; g.calledAt = 17;
  },
  target: (g) => g.prizeAt(),

  story(g, dt) {
    const d = away(g, JOB2.garage), mine = g.inPrize;
    if (g.stage !== 'drive' && g.stage !== 'shake') return;
    // the owner, out of the staircase in what he sleeps in; then his call to the police
    if (g.wokenAt > 0 && (g.wokenAt -= dt) <= 0) { g.owner = g.people.add('owner', JOB2.owner.x, JOB2.owner.z, 0); g.shoutOwner('w_moje'); }
    if (g.calledAt > 0) {
      const was = g.calledAt; g.calledAt -= dt;
      if (was > 11 && g.calledAt <= 11) g.shoutOwner('w_znam');
      if (was > 8.2 && g.calledAt <= 8.2) g.shoutOwner('w_dzwonie');
      if (was > 6.6 && g.calledAt <= 6.6) g.voices.say('c_obudzil');
      if (g.calledAt <= 0) g.once('patrol', () => { g.heat.raise(46); g.spawnPatrol(false); g.log('patrol'); });
    }
    if (g.heat.wanted && g.patrols.seen) g.once('tail', () => g.voices.say('c_ogon'));
    // what the car is worth goes down with every knock
    const b = Math.round(g.prizeBlacha);
    if (b < g.prizeWas - 1) {
      g.prizeWas = b;
      if (b < JOB2.scrap) return void g.fail('Złom.', 'c_koniec_zlom', 'zlom');
      g.voices.say(b < JOB2.scrap + 14 ? 'c_rysa3' : g.said.has('scratch') ? 'c_rysa2' : 'c_rysa1');
      g.said.add('scratch');
    }
    if (!g.inCar && away(g, g.prizeAt()) > 25) g.once('left', () => g.voices.say('c_wracaj'));
    if (done(g) > 0.5) g.once('middle', () => g.voices.say('c_polowa'));
    if (g.stage === 'drive' && clock(g, 'c_koniec_czas')) return;
    if (d < 45 && mine && !g.heat.wanted) g.once('gate', () => g.voices.say('c_brama'));
    if (d < 26 && mine && g.heat.wanted && g.stage === 'drive') g.shake('c_bez_pal');
    if (g.stage === 'shake' && !g.heat.wanted) g.once('clean', () => g.voices.say('c_czysto'));
    if (d < JOB2.garage.r && mine && !g.heat.wanted && Math.abs(g.car.speed) < 2.2) { g.voices.say('s_stop'); g.win(1700); }
  },

  task(g) {
    const go = { x: JOB2.garage.x, z: JOB2.garage.z }, at = g.prizeAt();
    if (g.stage === 'getin') return { text: g.inCar ? 'Wysiądź i znajdź bordowe auto' : 'Zabierz bordowe auto', x: at.x, z: at.z };
    if (g.stage !== 'drive' && g.stage !== 'shake') return { text: '', x: null };
    if (!g.inPrize) return { text: g.inCar ? 'To nie to auto. Wróć po bordowe' : 'Wracaj do bordowego', x: at.x, z: at.z };
    if (g.stage === 'shake' && g.heat.wanted) return { text: 'Zgub pały', x: null };
    return { text: away(g, go) < 45 ? 'Wjedź przed środkową bramę' : 'Odstaw auto do garażu', ...go, far: true };
  },

  pay: (g) => payForCar({ late: -g.left0, blacha: g.prizeBlacha }),
  won: (g) => (g.left0 < 0 ? 'r_wygrana_pozno' : g.prizeBlacha < 85 ? 'c_wygrana_rysy' : 'c_wygrana'),
};

// Somebody in the boot, at night. quiet: nothing to shoot with, the trigger is the radio. What he is doing there comes out
// at the end, and it is not what the player has been thinking all the way
const inTheBoot = {
  ...JOB3,
  name: 'Bagażnik', quiet: true,
  cards: ['n_karta1', 'n_karta2', 'n_karta3'], first: 'n_szukaj',
  goalName: 'Las Młociński',
  goal: JOB3.drop,

  reset(g) {
    g.setPrize(JOB3.car);
    g.trunk = new Trunk();
    g.bangAt = 1; g.mutterAt = 5; g.openedAt = 0; g.eyed = 0;
    for (const p of JOB3.posts) g.patrols.stand(p);
    g.meet(JOB3);
  },
  begin(g) { g.voices.say('n_szukaj'); },
  took(g, prize) {
    if (g.stage !== 'getin') return;
    if (!prize) { g.voices.say('n_nie_to'); return; }
    g.setOff(null);
    g.trunk.noise = 38; // the door woke him
    g.voices.say('n_slysze');
  },
  target: (g) => g.prizeAt(),

  // the car took a knock at `speed` m/s
  knock(g, speed) {
    if (!g.trunk.knock(speed)) return;
    g.bangAt = 0.25;
    if (g.stage !== 'drive' && g.stage !== 'shake') return;
    if (speed > 5 && g.voices.any(['t_dziura', 't_glowa', 't_delikatnie'])) g.mutterAt = 7;
    if (g.trunk.bruises === 2) g.once('slow', () => g.voices.say('n_powoli'));
  },

  story(g, dt) {
    const t = g.trunk, mine = g.inPrize, d = away(g, JOB3.drop), going = g.stage === 'drive' || g.stage === 'shake';
    if (g.stage === 'open') {
      if (g.openedAt > 0 && (g.openedAt -= dt) <= 0) g.win(300);
      return;
    }
    if (!going) { if (g.stage === 'getin') this.bang(g, dt, 30); return; } // that is how you know which car
    const reported = t.update(dt, mine ? { slip: g.car.slip || 0, speed: Math.abs(g.car.speed) } : {});
    this.bang(g, dt, t.noise);
    if ((g.mutterAt -= dt) <= 0) {
      g.mutterAt = 2;
      if (mine && t.radio > 0 && g.voices.say('t_radio')) g.mutterAt = 12;
      else if (mine && t.noise > 24 && g.voices.any(['t_ile', 't_umowa', 't_place', 't_duszno', 't_zona'])) g.mutterAt = 8 + Math.random() * 6;
    }
    if (g.prizeBlacha <= 0) return void g.fail('Auto stoi.', 'n_koniec_auto', 'wrak');
    if (t.loud && mine) g.once('radio', () => g.voices.say('n_radio'));
    // somebody in a window, or a patrol at the kerb
    if (reported && !g.heat.wanted) { g.log('uslyszeli'); g.alarm(); g.voices.say('n_uslyszeli'); }
    for (const p of g.patrols.posts) {
      const pd = away(g, p.position), speed = Math.abs(g.me.speed || 0);
      if (pd < 190 && mine && !g.heat.wanted) g.once(`post${p.i}`, () => g.voices.say(p.i ? 'n_patrol2' : 'n_patrol'));
      if (!p.seen || !mine || !suspects({ d: pd, speed, loud: t.loud, knocked: g.played - g.lastKnock < 1 })) { if (pd < 42) p.past = true; else if (p.past && pd > 58) { p.past = false; g.eyed = 0; if (!g.heat.wanted) g.once(`past${p.i}`, () => g.voices.say(p.i ? 'n_minal2' : 'n_minal')); } continue; }
      g.eyed += dt;
      if (g.eyed < 0.5) continue; // the time to brake
      g.eyed = 0;
      g.log('patrol', t.loud ? 'halas' : 'predkosc');
      g.patrols.wake(p);
      g.alarm();
      g.voices.say(t.loud ? 'p_puka' : 'p_za_szybko');
    }
    if (g.heat.wanted && g.patrols.seen) g.once('tail', () => g.voices.say('n_ogon'));
    if (!g.inCar && away(g, g.prizeAt()) > 25) g.once('left', () => g.voices.say('n_wracaj'));
    if (done(g) > 0.5) g.once('middle', () => g.voices.say('n_polowa'));
    if (g.stage === 'drive' && clock(g, 'n_koniec_czas')) return;
    if (d < 240 && mine && !g.heat.wanted) g.once('trees', () => g.voices.say('n_las'));
    if (d < 32 && mine && g.heat.wanted && g.stage === 'drive') g.shake('n_bez_pal');
    if (g.stage === 'shake' && !g.heat.wanted) g.once('clean', () => g.voices.say('n_czysto'));
    if (d < JOB3.drop.r && mine && !g.heat.wanted && Math.abs(g.car.speed) < 2.2) { g.stage = 'open'; g.sounds.radio(0); t.radio = 0; g.log('las', String(Math.round(g.left0))); g.voices.say('n_otworz'); }
  },

  // his fists on the lid: the louder he is, the faster and harder
  bang(g, dt, noise) {
    if (noise < 14 || (g.bangAt -= dt) > 0) return;
    g.bangAt = (3.1 - noise * 0.021) * (0.75 + Math.random() * 0.5);
    g.thump(0.35 + noise / 130);
  },

  open(g) {
    if (g.openedAt > 0) return;
    g.letOut();
    g.openedAt = Math.max(3.4, g.voices.length('t_nareszcie') + 1);
  },

  task(g) {
    const go = { x: JOB3.drop.x, z: JOB3.drop.z }, at = g.prizeAt();
    if (g.stage === 'getin') return { text: g.inCar ? 'Wysiądź i znajdź auto, które puka' : 'Weź auto, które puka', x: at.x, z: at.z };
    if (g.stage === 'open') return g.openedAt > 0 ? { text: '', x: null } : { text: g.inCar ? 'Wysiądź i otwórz bagażnik' : 'Otwórz bagażnik', x: at.x, z: at.z };
    if (g.stage !== 'drive' && g.stage !== 'shake') return { text: '', x: null };
    if (!g.inPrize) return { text: 'Wracaj do auta z bagażnikiem', x: at.x, z: at.z };
    if (g.stage === 'shake' && g.heat.wanted) return { text: 'Zgub pały', x: null };
    const post = !g.heat.wanted && g.patrols.posts.some((p) => away(g, p.position) < 150);
    return { text: post ? 'Pały przy drodze: do 60 i cicho' : g.trunk.loud ? 'Słychać go. Daj radio' : away(g, go) < 45 ? 'Stań pod lasem' : 'Zawieź bagażnik do lasu', ...go, far: true };
  },

  pay: (g) => payForTrunk({ late: -g.left0, bruises: g.trunk.bruises }),
  won: (g) => (g.trunk.bruises > 7 ? 'n_wygrana_siniaki' : 'n_wygrana'),
  rows: (g) => [['Siniaki', String(g.trunk.bruises)]],
};

// Home, with somebody behind. Nothing to deliver: the way is the easy part, coming to it alone is the job. Any car will do,
// and another car is the best way out: they look for the old one
const theTail = {
  ...JOB4,
  name: 'Ogon', second: 'Ogon',
  cards: ['d_karta1', 'd_karta2', 'd_karta3'], first: 'd_auto',
  goalName: 'Dom, Piaski',
  goal: JOB4.drop,

  reset(g) { g.trail = new Trail(); g.lastBody = g.body; g.openAt = 0; g.calm = 0; g.wave = 0; g.passed = 0; },
  begin(g) { g.voices.say('d_auto'); },
  took(g) {
    if (g.stage === 'getin') g.setOff('d_start');
    else if (g.body !== g.lastBody && g.trail.on && !g.tails.seen) { g.trail.swap(); g.voices.say('d_nowe'); }
    g.lastBody = g.body;
  },
  target: (g) => g.car.position,

  // n cars after you; ahead: they have been waiting on the way
  send(g, n, ahead, wave = 1) {
    g.tails.wanted = n; g.wave = wave; g.tails.open = false; g.openAt = JOB4.hide;
    g.sendAt = 0; g.sendAhead = ahead;
    g.trail.begin();
    g.log('ogon', String(wave));
  },
  bolt(g) { if (!g.tails.open) { g.tails.open = true; g.voices.say('d_atak'); g.markers.event('banner', { key: 'run' }); } },

  story(g, dt) {
    if (g.stage !== 'drive') return;
    const w = done(g), d = away(g, JOB4.drop), t = g.trail, speed = Math.abs(g.me.speed || 0), sees = g.tails.seen;
    g.passed += dt;
    if (g.wave === 0 && (w > JOB4.first || g.passed > JOB4.soon)) { this.send(g, 1, false); g.voices.say('d_ogon'); }
    if (g.wave === 1 && !t.on && g.calm <= 0 && w > JOB4.second) { this.send(g, 1, true, 2); g.voices.say('d_drugi'); }
    if (t.on) {
      // on the road again when one has got too far behind
      g.sendAt -= dt;
      if (g.tails.hunting.length < g.tails.wanted && g.sendAt <= 0) g.sendAt = g.tails.spawn(g.probe(), { ahead: g.sendAhead }) ? 7 : 0.6;
      if (sees) { g.openAt -= dt; if (g.openAt <= 0) this.bolt(g); }
      if (t.value > 80) g.once(`turn${g.wave}`, () => g.voices.say('d_skrec'));
      if (g.shots > 0) { g.once('shots', () => g.voices.say('d_strzal')); if (sees) this.bolt(g); }
      if (d < JOB4.near && sees) { g.once('nothere', () => { g.voices.say('d_nie_tu'); g.markers.event('banner', { key: 'home' }); }); this.bolt(g); }
      if (d < JOB4.yard && sees) return void g.fail('Znają adres.', 'd_koniec_dom', 'dom');
      if (d < JOB4.yard && !sees && speed < 2) g.once('still', () => g.voices.say('d_schowaj'));
      if (t.update(dt, { seen: sees, still: speed < 1, close: g.tails.close })) {
        g.tails.wanted = 0; g.tails.open = false; g.calm = TRAIL.calm; g.log('zgubiony', String(t.lost));
        g.voices.say(g.wave > 1 ? 'd_czysto' : t.lost > 1 ? 'd_cisza' : 'd_zgubiony');
      }
    } else if ((g.calm -= dt) <= 0 && sees && g.wave > 0) { t.begin(30); g.tails.wanted = 1; g.openAt = 12; } // drove into them again
    if (w > 0.4) g.once('middle', () => g.voices.say('d_polowa'));
    if (clock(g, 'd_koniec_czas')) return;
    if (d < JOB4.near && g.heat.wanted) g.once('law', () => g.voices.say('d_paly'));
    if (d < JOB4.drop.r && !t.on && !g.heat.wanted && speed < 2.2) { g.voices.say('d_klucze'); g.win(1900); }
  },

  task(g) {
    const go = { x: JOB4.drop.x, z: JOB4.drop.z };
    if (g.stage === 'getin') return { text: g.touch.available ? 'Wsiądź do auta' : 'Wsiądź do auta (F)', ...g.car.position };
    if (g.stage !== 'drive') return { text: '', x: null };
    const d = away(g, go);
    if (!g.inCar) return { text: g.blacha > 0 ? 'Wracaj do auta albo weź inne' : 'Znajdź inne auto', x: g.blacha > 0 ? g.car.position.x : null, z: g.car.position.z };
    if (g.blacha <= 0) return { text: 'Wysiądź i znajdź inne auto', x: null };
    if (g.trail.on && d < JOB4.near) return g.tails.seen ? { text: 'Nie tu! Odciągnij ich od domu', x: null } : { text: 'Schowaj się, jeszcze krążą', ...go, far: true };
    if (g.trail.on) return { text: g.tails.seen ? 'Zgub ogon' : 'Nie widzą cię. Oby tak dalej', ...go, far: true };
    if (g.heat.wanted && d < JOB4.near) return { text: 'Zgub pały', x: null };
    return { text: d < 45 ? 'Stań pod domem' : 'Wracaj do domu', ...go, far: true };
  },

  pay: (g) => payForHome({ late: -g.left0, blacha: g.blacha }),
  won: (g) => (g.left0 < 0 ? 'r_wygrana_pozno' : g.shots > 0 ? 'd_wygrana_glosno' : 'd_wygrana'),
  rows: (g) => [['Zgubieni', String(g.trail.lost)]],
};

const JOBS = [threeMinutes, notYours, inTheBoot, theTail];

export { JOBS };
