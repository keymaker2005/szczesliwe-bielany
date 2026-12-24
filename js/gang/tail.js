// js/gang/tail.js
// The ones who follow and are not the police (js/gang/jobs.js, "Ogon"). They drive as the patrols do (patrol.js), but
// first they only keep behind: a black car that turns where you turn and stops where you stop. Later, or once shot at,
// they stop hiding and come for you. What they know of you is counted in rules.js (Trail), not here.

import { createKanciak } from './car-model.js';
import { Patrols } from './patrol.js';
import { TRAIL } from './rules.js';

const KEEP = { near: 24, far: 38 }; // m behind while they still hide
const BLACK = 0x101114;

class Tails extends Patrols {
  constructor(scene, options) {
    super(scene, { ...options, max: 2, range: 88, make: (i) => createKanciak({ paint: BLACK, roof: BLACK, plate: `WX ${6610 + i * 3}` }) });
    this.open = false; // they do not hide any more
    this.close = false; // one of them stands right beside you, whatever is between
    this.shaken = 2; // no policemen: a hit costs them longer
  }

  clear() { super.clear(); this.open = this.close = false; this.wanted = 0; }

  // slower than you on a straight: a long street is as good as a corner
  terms({ hold, tailTop } = {}) { super.terms({ hold, copTop: tailTop }); }

  update(dt, elapsed, player) {
    const now = super.update(dt, elapsed, player);
    const d = this.hunting.reduce((m, p) => Math.min(m, Math.hypot(p.position.x - player.position.x, p.position.z - player.position.z)), Infinity);
    this.close = d < TRAIL.close;
    if (d < TRAIL.beside) this.seen = now.seen = true; // a van between you does not hide you from there
    return now;
  }

  // hiding: as fast as you, a little faster when far behind, and at a stand when you stand
  pace(p, to, d, speed) {
    if (this.open) return super.pace(p, to, d, speed);
    if (d < KEEP.near) return Math.max(0, speed - 5);
    if (d < KEEP.far) return speed;
    return Math.max(13, Math.min(speed + 7, this.tune.top));
  }
}

export { Tails, KEEP };
