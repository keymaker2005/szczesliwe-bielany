// js/governor.js
// Keeps the frame rate by itself. Where frames come late (a weaker device, a busy street, a battery saver) the game
// takes the quality down a step at a time (shadows, how far the static city is drawn, the lines of the picture) and,
// where there has been room for a good while, brings it back, with a longer wait after every try that failed. It reads
// only the time between frames, so it needs no knowledge of what is slow: the steps are ordered by what they cost the
// eye, the cheapest first.
//
// The display holds a frame to its refresh interval (16.7 ms at 60 Hz), so a fast game and a game that just manages
// look alike in the median; that is why the test is the slow quarter of the frames (p75), not the average.

// One step = what the game is asked for. shadow: the reach of the shadows (1 = 210 m), cull: the distance scale of the
// static city (1 = as designed), pixels: the lines of the picture (1 = as designed, js/quality.js)
const LEVELS = [
  { shadow: 1, cull: 1, pixels: 1 },
  { shadow: 0.75, cull: 1, pixels: 1 },
  { shadow: 0.75, cull: 0.85, pixels: 1 },
  { shadow: 0.75, cull: 0.85, pixels: 0.88 },
  { shadow: 0.55, cull: 0.7, pixels: 0.88 },
  { shadow: 0.55, cull: 0.7, pixels: 0.74 },
  { shadow: 0.4, cull: 0.55, pixels: 0.66 },
];

const WINDOW = 90; // frames judged together (1.5 s at 60 Hz)
const CHECK = 30; // how often the judgement is made, in frames
const SETTLE = 75; // frames to wait after a step: the first ones after a change of size are slow in themselves
const SLOW = 19.5; // ms: the slow quarter of the frames is slower than this = below ~51 frames a second: a step down
const FINE = 18.5; // ms: the slow tenth is quicker than this = the frame rate is held with room to spare
const STALL = 250; // ms: a frame this long is a pause (a tab left, a dialog), not a measurement
const WAIT_UP = 20000; // ms of room before a step up; doubled for every failed try (at most 3 times)
const KEPT = 12000; // ms a step up has to last to count as good

class Governor {
  constructor({ apply, levels = LEVELS, startLevel = 0, fixed = false } = {}) {
    this.apply = apply || (() => {});
    this.levels = levels;
    this.fixed = fixed; // a level held by hand (?gov=3): measured, never changed
    this.level = 0;
    this.ring = new Float32Array(WINDOW);
    this.filled = 0;
    this.head = 0;
    this.sinceStep = 0; // frames since the last change
    this.sinceCheck = 0;
    this.room = 0; // ms the frame rate has been held with room to spare
    this.fails = 0;
    this.clock = 0; // ms of measured time
    this.upAt = -1e9; // when the last step up was made (-1e9: none to be judged)
    this.steps = []; // [clock, level] of every change, for the report
    this.stats = { p50: 0, p75: 0, p90: 0 };
    if (startLevel) this.set(startLevel, 'start');
  }

  get max() { return this.levels.length - 1; }
  get current() { return this.levels[this.level]; }

  set(level, why = '') {
    const to = Math.max(0, Math.min(this.max, level));
    if (to === this.level) return;
    this.level = to;
    this.sinceStep = 0;
    this.room = 0;
    this.steps.push([Math.round(this.clock), to, why]);
    this.apply(this.levels[to], to);
  }

  // dt: ms since the previous frame
  frame(dt) {
    if (!(dt > 0) || dt > STALL) { // a pause: the window is not to be judged across it
      this.filled = 0;
      this.head = 0;
      this.sinceStep = 0;
      return;
    }
    this.clock += dt;
    this.ring[this.head] = dt;
    this.head = (this.head + 1) % WINDOW;
    if (this.filled < WINDOW) this.filled++;
    this.sinceStep++;
    if (this.fixed || this.filled < WINDOW || this.sinceStep < SETTLE) return;
    this.room += dt;
    if (++this.sinceCheck < CHECK) return;
    this.sinceCheck = 0;
    this.judge();
  }

  judge() {
    const s = Float32Array.from(this.ring).sort();
    const at = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))];
    this.stats = { p50: at(0.5), p75: at(0.75), p90: at(0.9) };
    if (this.stats.p75 > SLOW || this.stats.p50 > 30) {
      if (this.level < this.max) {
        // a step up that did not hold makes the next try wait longer
        if (this.clock - this.upAt < KEPT) this.fails = Math.min(3, this.fails + 1);
        this.upAt = -1e9;
        this.set(this.level + 1, 'slow ' + this.stats.p75.toFixed(1));
      }
      this.room = 0;
      return;
    }
    if (this.stats.p90 > FINE) { this.room = 0; return; }
    if (this.upAt > 0 && this.clock - this.upAt > KEPT) { // the last step up held: the next may come sooner
      this.fails = Math.max(0, this.fails - 1);
      this.upAt = -1e9;
    }
    if (this.level > 0 && this.room >= WAIT_UP * 2 ** this.fails) {
      this.upAt = this.clock;
      this.set(this.level - 1, 'room');
    }
  }
}

export { Governor, LEVELS };
