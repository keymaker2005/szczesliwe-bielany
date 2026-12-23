// js/gang/debt.js
// What you owe Rysiek. Every job done takes its pay off the debt, every job lost puts a hundred on it; the browser
// remembers both the debt and how far you have got (where it may keep anything: not in the trial on claude.ai, there it
// lasts until the page is closed).

const START = 4000, FINE = 100, KEY = 'bielany2-dlug';

class Debt {
  // store: localStorage or anything with getItem / setItem; jobs: how many there are; carried: what pack() gave before
  // the page was loaded again for another part of the city (worlds.js): it is newer than the store
  constructor(store = null, jobs = 1, carried = '') {
    this.store = store; this.jobs = jobs;
    this.clear(false);
    try {
      const o = JSON.parse(store?.getItem(KEY) || 'null');
      if (o && Number.isFinite(o.owed) && Number.isInteger(o.next)) { this.owed = Math.max(0, Math.round(o.owed)); this.next = Math.min(Math.max(0, o.next), jobs); this.lost = o.lost | 0; }
    } catch { /* nothing readable: a new start */ }
    const c = /^(\d{1,7})\.(\d{1,2})\.(\d{1,4})$/.exec(carried || '');
    if (c) { this.owed = Number(c[1]); this.next = Math.min(jobs, Number(c[2])); this.lost = Number(c[3]); this.save(); }
  }

  pack() { return `${this.owed}.${this.next}.${this.lost}`; }

  clear(save = true) { this.owed = START; this.next = 0; this.lost = 0; if (save) this.save(); }
  save() { try { this.store?.setItem(KEY, JSON.stringify({ owed: this.owed, next: this.next, lost: this.lost })); } catch { /* it lasts as long as the page */ } }

  get begun() { return this.next > 0 || this.lost > 0 || this.owed !== START; }

  // Job i is done for `pay`. Only the first time does it move the story on; the money counts every time
  won(i, pay) { const was = this.owed; this.owed = Math.max(0, this.owed - Math.max(0, Math.round(pay))); if (i === this.next) this.next++; this.save(); return { was, now: this.owed }; }
  failed() { const was = this.owed; this.owed += FINE; this.lost++; this.save(); return { was, now: this.owed }; }
}

const zl = (n) => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} zł`;

export { Debt, START, FINE, zl };
