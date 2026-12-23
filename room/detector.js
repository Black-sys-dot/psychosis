// Hears the player's room: keeps the last 90 s, tracks how quiet the room is, and cuts out
// every separate sound with a guess at what it was. No browser APIs, so it can be tested in node.
import { rms } from '../src/dsp.js';

export const BLOCK = 512;

export class Detector {
  constructor(sr) {
    this.sr = sr;
    this.ring = new Float32Array(sr * 90);
    this.n = 0;                 // samples heard so far
    this.levels = [];           // recent block levels, for the noise floor
    this.floor = 0.002;
    this.level = 0;
    this.masked = false;        // true while we are playing something that could leak into the mic
    this.cur = null;
    this.events = [];
    this.onEvent = null; this.onOnset = null;
    this.hp = [0, 0];
    this.lastLoud = -1e9;
  }
  get time() { return this.n / this.sr; }
  get loud() { return !!this.cur && this.time - this.cur.lastLoud < 0.16; }
  get quietFor() { return this.time - this.lastLoud; }

  push(x) {
    const { sr, ring } = this;
    // rumble (fans, traffic, desk bumps) should not count as sound
    const k = Math.exp((-2 * Math.PI * 110) / sr);
    let s = 0, pk = 0, [px, py] = this.hp;
    for (let i = 0; i < x.length; i++) {
      ring[(this.n + i) % ring.length] = x[i];
      const y = k * (py + x[i] - px); px = x[i]; py = y;
      s += y * y; pk = Math.max(pk, Math.abs(y));
    }
    this.hp = [px, py];
    this.n += x.length;
    const prev = this.level, lv = (this.level = Math.sqrt(s / x.length));
    this.levels.push(lv);
    if (this.levels.length > (12 * sr) / BLOCK) this.levels.shift();
    if (this.levels.length % 8 === 0 || this.levels.length > 1000) {
      if (((this.n / BLOCK) | 0) % 8 === 0) {
        const o = this.levels.slice().sort((a, b) => a - b);
        this.floor = Math.max(1e-5, o[Math.floor(o.length * 0.25)]);
      }
    }
    if (this.time < 0.6) return; // let the floor settle
    const th = Math.max(this.floor * (this.masked ? 9 : 3.2), 0.0006);
    const t = this.time;
    if (lv > th) {
      this.lastLoud = t;
      if (!this.cur) { this.cur = { t0: t - x.length / sr, attacks: [], peak: 0, blocks: 0, loudBlocks: 0, sum: 0 }; this.onOnset?.(); }
      const c = this.cur;
      c.lastLoud = t; c.loudBlocks++; c.sum += lv * lv; c.peak = Math.max(c.peak, pk);
      const lastAttack = c.attacks.at(-1) ?? -1;
      if (lv > prev * 3.5 && lv > th * 1.5 && t - lastAttack > 0.09) c.attacks.push(t);
    }
    if (this.cur) {
      this.cur.blocks++;
      if (t - this.cur.lastLoud > 0.35 || t - this.cur.t0 > 5) this.finish();
    }
  }

  finish() {
    const c = this.cur; this.cur = null;
    const t0 = Math.max(0, c.t0 - 0.03), t1 = c.lastLoud + 0.13, x = this.slice(t0, t1), dur = c.lastLoud - c.t0;
    const level = Math.sqrt(c.sum / c.loudBlocks);
    const pitched = this.pitched(x);
    const perHit = (c.loudBlocks * BLOCK) / this.sr / Math.max(1, c.attacks.length);
    let kind = 'move';
    if (pitched > 0.55 && dur > 0.12 && perHit > 0.1) kind = 'voice';
    else if (c.attacks.length && perHit < (pitched < 0.4 ? 0.32 : 0.13)) kind = 'tap'; // a clap in an echoey room rings longer
    else if (dur > 0.45 && c.attacks.length === 0) kind = 'breath';
    const ev = { kind, x, t0, t1, dur, level, peak: c.peak, pitched, floor: this.floor,
      gaps: c.attacks.slice(1).map((a, i) => a - c.attacks[i]), hits: Math.max(1, c.attacks.length), masked: this.masked };
    this.events.push(ev);
    if (this.events.length > 80) this.events.shift();
    this.onEvent?.(ev);
  }

  // How voice-like: strongest repetition between 75 and 400 Hz around the loudest moments.
  pitched(x) {
    const { sr } = this, W = Math.floor(sr * 0.04);
    if (x.length < W * 2) return 0;
    const spots = [];
    for (let i = 0; i + W * 2 < x.length; i += W) spots.push([rms(x, i, i + W), i]);
    spots.sort((a, b) => b[0] - a[0]);
    const scores = spots.slice(0, 5).map(([, i]) => {
      let best = 0;
      for (let lag = Math.floor(sr / 400); lag < sr / 75; lag += 2) {
        let ab = 0, aa = 0, bb = 0;
        for (let j = 0; j < W; j += 2) { const a = x[i + j], b = x[i + j + lag] ?? 0; ab += a * b; aa += a * a; bb += b * b; }
        best = Math.max(best, ab / Math.sqrt(aa * bb + 1e-12));
      }
      return best;
    }).sort((a, b) => a - b);
    return scores[scores.length >> 1] ?? 0;
  }

  slice(t0, t1) {
    const a = Math.max(0, this.n - this.ring.length + 1, Math.floor(t0 * this.sr)), b = Math.min(this.n, Math.floor(t1 * this.sr));
    const o = new Float32Array(Math.max(0, b - a));
    for (let i = 0; i < o.length; i++) o[i] = this.ring[(a + i) % this.ring.length];
    return o;
  }

  // The calmest stretch of the last `within` seconds.
  quietest(seconds, within) {
    const x = this.slice(this.time - within, this.time), h = Math.floor(this.sr * 0.1), L = Math.floor(seconds * 10);
    const e = [];
    for (let i = 0; i + h <= x.length; i += h) e.push(rms(x, i, i + h));
    if (e.length <= L) return x;
    let best = Infinity, at = 0;
    for (let i = 0; i + L <= e.length; i++) {
      const worst = Math.max(...e.slice(i, i + L));
      if (worst < best) { best = worst; at = i; }
    }
    return x.slice(at * h, (at + L) * h);
  }
}
