// Every non-voice sound in the game, synthesised from noise and sine waves.
import {
  rng, buf, noise, pink, biquad, addModes, mix, normalize, fade, loopable, reverse,
} from './dsp.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;

export function rain(sr) {
  const r = rng(11), n = sr * 13;
  const wash = biquad(biquad(pink(n, r), sr, 'hp', 350), sr, 'lp', 5200);
  const low = biquad(pink(n, r), sr, 'lp', 260);
  const o = new Float32Array(n);
  mix(o, wash, 0.5); mix(o, low, 0.35);
  // drops landing on the sill and the glass
  for (let t = 0; t < 12.8; t += -Math.log(1 - r()) * 0.035) {
    const f = lerp(900, 4200, r() * r());
    addModes(o, sr, t, [[f, 1, 0.004 + r() * 0.006], [f * 1.7, 0.4, 0.003]], 0.03 + 0.12 * r() ** 4);
  }
  // a slow gutter drip with a hollow note
  for (let t = 0.7; t < 12; t += 1.6 + r() * 1.3) {
    addModes(o, sr, t, [[520 + r() * 90, 1, 0.03], [1240, 0.5, 0.015]], 0.13);
  }
  return normalize(loopable(o, sr, 1), 0.7);
}

export function clock(sr) {
  const o = buf(sr, 2), r = rng(5);
  const hit = (t, f, g) => {
    addModes(o, sr, t, [[f, 1, 0.006], [f * 1.58, 0.7, 0.004], [f * 2.71, 0.4, 0.003], [310, 0.5, 0.018]], g);
    const c = fade(noise(Math.floor(sr * 0.003), r), sr, 0, 0.003);
    mix(o, c, 0.5 * g, Math.floor(t * sr));
  };
  hit(0.02, 2350, 1); hit(0.045, 1900, 0.25);
  hit(1.02, 1980, 0.85); hit(1.043, 1700, 0.2);
  return normalize(o, 0.7);
}

export function roomTone(sr) {
  const r = rng(3), n = sr * 11;
  const o = biquad(biquad(pink(n, r), sr, 'lp', 180), sr, 'hp', 35);
  const air = biquad(pink(n, r), sr, 'bp', 900, 0.5);
  mix(o, air, 0.08);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    o[i] += 0.012 * Math.sin(TAU * 100 * t) + 0.006 * Math.sin(TAU * 200 * t) + 0.003 * Math.sin(TAU * 300 * t);
  }
  return normalize(loopable(o, sr, 1), 0.6);
}

// Warm, slow chord under the relaxation. 12 s loop, partials snapped to the loop length.
export function pad(sr) {
  const L = 12, o = buf(sr, L);
  const notes = [110, 164.81, 220, 277.18, 329.63];
  notes.forEach((f0, k) => {
    for (const det of [-0.25, 0, 0.25]) {
      const f = Math.round((f0 + det) * L) / L;
      for (let h = 1; h <= 4; h++) {
        const a = 0.2 / (h * h) / (1 + k * 0.35), ph = k * 1.3 + det * 9 + h;
        const lfo = (1 + (k % 3)) / L;
        for (let i = 0; i < o.length; i++) {
          const t = i / sr;
          o[i] += a * Math.sin(TAU * f * h * t + ph) * (0.7 + 0.3 * Math.sin(TAU * lfo * t + k));
        }
      }
    }
  });
  return normalize(o, 0.6);
}

// Low beating cluster. More felt than heard.
export function dread(sr) {
  const L = 12, r = rng(77), o = buf(sr, L);
  const fs = [41, 43.5, 58, 61.5, 87, 92.25, 123];
  fs.forEach((f0, k) => {
    const f = Math.round(f0 * L) / L;
    for (let i = 0; i < o.length; i++) {
      const t = i / sr;
      const v = Math.sin(TAU * f * t + k * 2);
      o[i] += (v + 0.35 * Math.sin(TAU * 2 * f * t + k) + 0.2 * v * v * v) * 0.16 * (0.6 + 0.4 * Math.sin((TAU * (1 + (k % 4)) * t) / L + k));
    }
  });
  const grit = loopable(biquad(pink(sr * (L + 1), r), sr, 'bp', 240, 1.5), sr, 1);
  mix(o, grit, 0.7);
  return normalize(o, 0.75);
}

// Floorboard: wood sticking and slipping. Friction pulses speed up and slow down
// and ring the plank's resonances.
export function creak(sr, seed = 1, dur = 1.1) {
  const r = rng(seed), o = buf(sr, dur + 0.4), pulses = buf(sr, dur + 0.4);
  const base = 26 + r() * 22, bend = 20 + r() * 45;
  let t = 0.02;
  while (t < dur) {
    const u = t / dur;
    const env = Math.sin(Math.PI * u) ** 0.6 * (0.5 + 0.5 * r());
    const i = Math.floor(t * sr);
    for (let k = 0; k < 14; k++) pulses[i + k] += env * (r() * 2 - 1) * (1 - k / 14) + (k === 0 ? env : 0);
    t += (1 / (base + bend * Math.sin(Math.PI * u * (0.8 + 0.5 * r())))) * (0.8 + 0.4 * r());
  }
  for (const [f, q, g] of [[190, 9, 1.1], [430, 14, 1], [760, 18, 0.9], [1240, 16, 0.55], [2100, 12, 0.25]]) {
    mix(o, biquad(pulses, sr, 'bp', f * (0.9 + 0.2 * r()), q), g);
  }
  return fade(normalize(o, 0.8), sr, 0.005, 0.15);
}

// A bare foot, put down carefully: heel, then sole, then the board taking the weight.
export function footstep(sr, seed = 1) {
  const r = rng(seed * 31), o = buf(sr, 0.9);
  const f = 62 + r() * 16;
  addModes(o, sr, 0.01, [[f, 1, 0.05], [f * 1.9, 0.5, 0.03], [f * 3.3, 0.22, 0.02]], 1);
  addModes(o, sr, 0.1 + r() * 0.03, [[f * 1.25, 0.5, 0.04], [f * 2.6, 0.2, 0.02]], 0.8);
  const skin = fade(biquad(noise(Math.floor(sr * 0.13), r), sr, 'bp', 1100, 0.7), sr, 0.03, 0.09);
  mix(o, skin, 0.13, Math.floor(0.07 * sr));
  mix(o, creak(sr, seed * 7 + 3, 0.3), 0.1 + 0.12 * r(), Math.floor(0.15 * sr));
  return fade(normalize(o, 0.85), sr, 0.001, 0.2);
}

// One breath. kind 'you' is clean; kind 'it' is lower, slower and wet.
export function breath(sr, dir, kind, seed = 1, dur = 2) {
  const r = rng(seed * 97 + (dir === 'in' ? 1 : 2)), n = Math.floor(sr * dur);
  const src = noise(n, r), o = new Float32Array(n);
  const scale = kind === 'it' ? 0.72 : 1;
  const rise = dir === 'in';
  const sweep = (a, b) => (i) => lerp(a, b, i / n) * scale;
  const bands = rise
    ? [[sweep(700, 1150), 2.2, 0.8], [sweep(1700, 2300), 3, 0.7], [sweep(3300, 3900), 2.5, 0.4]]
    : [[sweep(850, 480), 1.8, 1], [sweep(1500, 1100), 2.5, 0.6], [sweep(2700, 2200), 2.5, 0.25]];
  for (const [f, q, g] of bands) mix(o, biquad(src, sr, 'bp', f, q), g);
  let flutter = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = rise ? Math.sin((Math.PI * u ** 1.5) / 1) ** 1.2 : Math.sin(Math.PI * u ** 0.55) ** 1.5;
    if (kind === 'it') {
      // loose, irregular rattle in the throat
      flutter += (r() - 0.5) * 0.02; flutter *= 0.9995;
      const rate = 19 + 7 * Math.sin(u * 5);
      const rat = 0.62 + 0.38 * Math.sin(TAU * rate * (i / sr) + flutter * 30);
      o[i] *= env * rat;
    } else o[i] *= env;
  }
  if (kind === 'it') {
    for (let k = 0; k < 10; k++) { // wet clicks
      const f = 700 + r() * 1300;
      addModes(o, sr, dur * (0.15 + 0.65 * r()), [[f, 1, 0.003], [f * 1.4, 0.5, 0.002]], 0.05 + 0.08 * r());
    }
  }
  return fade(normalize(o, 0.8), sr, 0.02, 0.08);
}

// Three knocks on a door, close and completely dry, so they seem to be in the
// listener's own room and not in the recording.
export function knocks(sr) {
  const r = rng(8), o = buf(sr, 1.8);
  for (const [t, g] of [[0.02, 0.85], [0.39, 1], [0.8, 0.92]]) {
    const v = 0.97 + r() * 0.06;
    addModes(o, sr, t, [[96 * v, 0.9, 0.05], [182 * v, 1, 0.04], [271 * v, 0.6, 0.028], [410 * v, 0.45, 0.02], [690 * v, 0.25, 0.01], [1150 * v, 0.14, 0.006]], g);
    const c = fade(biquad(noise(Math.floor(sr * 0.008), r), sr, 'bp', 1800, 0.8), sr, 0, 0.007);
    mix(o, c, 0.5 * g, Math.floor(t * sr));
  }
  return normalize(o, 0.9);
}

export function heartbeat(sr) {
  const o = buf(sr, 0.7);
  addModes(o, sr, 0.01, [[48, 1, 0.06], [82, 0.35, 0.035]], 1);
  addModes(o, sr, 0.27, [[56, 0.8, 0.05], [94, 0.25, 0.03]], 0.75);
  return normalize(o, 0.9);
}

// Fingernails drawn slowly along wood.
export function scratch(sr, seed = 4) {
  const r = rng(seed), dur = 2.2, n = Math.floor(sr * dur), o = new Float32Array(n);
  for (let nail = 0; nail < 4; nail++) {
    let t = 0.05 + nail * 0.03;
    const p = buf(sr, dur);
    while (t < dur - 0.2) {
      const u = t / dur;
      p[Math.floor(t * sr)] += (0.4 + 0.6 * r()) * Math.sin(Math.PI * u) ** 0.7;
      t += (0.004 + 0.01 * r()) * (1.3 - 0.6 * Math.sin(u * 3));
    }
    mix(o, biquad(p, sr, 'bp', 1500 + nail * 420, 5), 1);
    mix(o, biquad(p, sr, 'bp', 3400 + nail * 300, 4), 0.5);
  }
  return fade(normalize(o, 0.7), sr, 0.05, 0.2);
}

// Swell that sucks up into a cut: reversed rumble and air.
export function inhaleSwell(sr) {
  const r = rng(21), n = sr * 4;
  const o = biquad(pink(n, r), sr, 'lp', (i) => 3500 * Math.exp((-4 * i) / n) + 90);
  addModes(o, sr, 0, [[52, 0.6, 0.9], [78, 0.4, 0.7], [110.5, 0.25, 0.6]], 1);
  for (let i = 0; i < n; i++) o[i] *= Math.exp((-3.2 * i) / n) * (1 - i / n);
  return fade(normalize(reverse(o), 0.85), sr, 0.2, 0.004);
}

// The ringing you only notice when everything else stops.
export function ringing(sr) {
  const L = 4, o = buf(sr, L);
  for (const [f, a] of [[6200, 1], [6203, 0.8], [7411, 0.3]]) {
    for (let i = 0; i < o.length; i++) o[i] += a * Math.sin((TAU * f * i) / sr);
  }
  return normalize(o, 0.5);
}

// Small bedroom impulse response: early reflections, then a short dark tail.
export function roomIR(sr, seconds = 0.7, seed = 1) {
  const chan = (s) => {
    const r = rng(s), n = Math.floor(sr * seconds);
    let o = noise(n, r);
    for (let i = 0; i < n; i++) o[i] *= Math.exp((-6.5 * i) / n) * Math.min(1, i / (sr * 0.012));
    o = biquad(biquad(o, sr, 'lp', (i) => 5200 * Math.exp((-2 * i) / n) + 400), sr, 'hp', 120);
    for (let k = 0; k < 9; k++) o[Math.floor(sr * (0.004 + 0.028 * r()))] += (r() > 0.5 ? 1 : -1) * (0.7 - k * 0.06);
    return o;
  };
  return [chan(seed * 100 + 1), chan(seed * 100 + 2)];
}

export function renderAll(sr) {
  const s = {
    rain: rain(sr), clock: clock(sr), room: roomTone(sr), pad: pad(sr), dread: dread(sr),
    knocks: knocks(sr), heart: heartbeat(sr), scratch: scratch(sr), swell: inhaleSwell(sr), ringing: ringing(sr),
    youIn: breath(sr, 'in', 'you', 1, 2.0), youOut: breath(sr, 'out', 'you', 1, 2.4),
  };
  for (let i = 1; i <= 3; i++) {
    s[`creak${i}`] = creak(sr, i * 13, 0.8 + i * 0.25);
    s[`itIn${i}`] = breath(sr, 'in', 'it', i + 10, 2.3 + i * 0.15);
    s[`itOut${i}`] = breath(sr, 'out', 'it', i + 10, 2.7 + i * 0.2);
  }
  for (let i = 1; i <= 5; i++) s[`step${i}`] = footstep(sr, i);
  return s;
}
