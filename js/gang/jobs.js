// js/gang/jobs.js
// The jobs, one after another. index.js runs the world (driving, stealing, shooting, patrols, the screen); a job says
// where it goes, what is to be done at every stage, what Rysiek has to say about it and what it pays.
// The stages are shared, so that everything that hangs on them (marks, patrols, the clock) works in every job:
//   getin   to the car the job is about      drive   on the way, against the clock
//   shake   there, but with the police behind   talk, fight, loot   the end of the first job
// g is the Gang (index.js). Nothing here draws or needs THREE.

import { JOB, JOB2, payFor, payForCar } from './rules.js';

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
  cards: ['r_karta1', 'r_karta2', 'r_karta3'],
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
  cards: ['c_karta1', 'c_karta2', 'c_karta3'],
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

const JOBS = [threeMinutes, notYours];

export { JOBS };
