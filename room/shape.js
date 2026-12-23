// Turns recordings of the player into things the player did not do.
import { rng, rms, fft, fade, normalize, reverse, biquad, peak } from '../src/dsp.js';

// Remove the room noise between and around sounds, so a copy does not bring its own hiss.
export function gate(x, sr, floor) {
  const o = x.slice(), h = Math.floor(sr * 0.01);
  let g = 0;
  for (let i = 0; i < x.length; i += h) {
    const e = rms(x, i, Math.min(x.length, i + h));
    const want = Math.min(1, Math.max(0, (e - floor * 1.3) / (floor * 2.2)));
    for (let j = i; j < Math.min(x.length, i + h); j++) { g += (want - g) * (want > g ? 0.02 : 0.0012); o[j] *= g; }
  }
  return fade(o, sr, 0.004, 0.03);
}

export function loudness(x, sr) {
  const h = Math.floor(sr * 0.03), e = [];
  for (let i = 0; i + h < x.length; i += h) e.push(rms(x, i, i + h));
  const top = Math.max(1e-6, ...e), on = e.filter((v) => v > top * 0.15);
  return on.length ? Math.sqrt(on.reduce((s, v) => s + v * v, 0) / on.length) : top;
}
export function setLoudness(x, sr, target, maxGain = 60) {
  const g = Math.min(maxGain, target / loudness(x, sr), 0.95 / (peak(x) || 1));
  return x.map((v) => v * g);
}

// Slower or faster without changing pitch (overlap-add, aligned to the waveform).
export function stretch(x, sr, factor) {
  const W = Math.floor(sr * 0.046), H = W >> 1, S = Math.floor(sr * 0.007);
  const o = new Float32Array(Math.ceil(x.length * factor) + W * 2);
  const win = Float32Array.from({ length: W }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W));
  let last = 0;
  for (let p = 0; p + W < x.length * factor; p += H) {
    let at = Math.floor(p / factor);
    if (p > 0) {
      const ideal = last + H; let best = -Infinity, pick = at;
      for (let s = -S; s <= S; s += 3) {
        const c = at + s; if (c < 0 || c + H >= x.length || ideal + H >= x.length) continue;
        let d = 0; for (let i = 0; i < H; i += 4) d += x[c + i] * x[ideal + i];
        if (d > best) { best = d; pick = c; }
      }
      at = pick;
    }
    for (let i = 0; i < W && at + i < x.length; i++) o[p + i] += x[at + i] * win[i];
    last = at;
  }
  return o.slice(0, Math.ceil(x.length * factor));
}

// It learns to say a word using only your recording of it.
// 0: throat noises in your voice. 1: right sounds, wrong order. 2: nearly. 3: you.
export function attempt(x, sr, stage, seed = 1) {
  const r = rng(seed * 131 + stage);
  if (stage >= 3) return x.slice();
  const cut = (a, b) => fade(x.slice(Math.floor(a * x.length), Math.floor(b * x.length)), sr, 0.008, 0.012);
  const glue = (parts) => {
    const n = parts.reduce((s, [p, gap]) => s + p.length + Math.floor(gap * sr), 0), o = new Float32Array(n);
    let at = 0;
    for (const [p, gap] of parts) { o.set(p, at); at += p.length + Math.floor(gap * sr); }
    return o;
  };
  if (stage === 0) {
    const parts = [];
    for (let i = 0; i < 9; i++) {
      const a = 0.05 + r() * 0.75, g = cut(a, a + 0.06 + r() * 0.1);
      parts.push([stretch(r() < 0.5 ? reverse(g) : g, sr, 1.6 + r() * 1.6), r() < 0.3 ? 0.12 + r() * 0.2 : 0]);
    }
    return biquad(glue(parts), sr, 'lp', 1900);
  }
  if (stage === 1) {
    return glue([[stretch(cut(0.6, 1), sr, 1.35), 0.16], [reverse(cut(0, 0.4)), 0.05], [stretch(cut(0.3, 0.7), sr, 1.7), 0.3], [stretch(cut(0, 0.45), sr, 1.5), 0]]);
  }
  return glue([[stretch(cut(0, 0.5), sr, 1.3), 0.34], [stretch(cut(0, 0.55), sr, 1.15), 0.1], [stretch(cut(0.5, 1), sr, 1.45), 0]]);
}

// A clap is close to an impulse, so its tail is the echo of the player's own room.
export function roomFromClap(x, sr, floor) {
  let p = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[p])) p = i;
  const N = 32768, re = new Float32Array(N), im = new Float32Array(N), len = Math.min(x.length - p, Math.floor(sr * 0.6));
  if (len < sr * 0.05) return null;
  for (let i = 0; i < len; i++) re[i] = x[p + i];
  fft(re, im);
  // flatten the clap's own colour, keep the room's fine detail
  const mag = new Float32Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
  const cum = new Float32Array(N / 2 + 2);
  for (let k = 0; k <= N / 2; k++) cum[k + 1] = cum[k] + mag[k];
  const top = peak(mag);
  for (let k = 0; k <= N / 2; k++) {
    const w = Math.max(8, k >> 2), a = Math.max(0, k - w), b = Math.min(N / 2, k + w);
    const g = 1 / Math.max((cum[b + 1] - cum[a]) / (b - a + 1), top * 0.02) ** 0.8;
    re[k] *= g; im[k] *= g;
    if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
  }
  for (let i = 0; i < N; i++) im[i] = -im[i];
  fft(re, im);
  // find the decay and continue it smoothly instead of ending in mic hiss
  const o = re.slice(0, Math.floor(sr * 0.6)), h = Math.floor(sr * 0.01), e = [];
  for (let i = 0; i + h <= len; i += h) e.push(rms(x, p + i, p + i + h));
  let end = e.findIndex((v, i) => i > 3 && v < floor * 2.2); if (end < 0) end = e.length;
  const T = Math.max(0.05, end * 0.01);
  for (let i = 0; i < o.length; i++) { const t = i / sr; if (t > T * 0.8) o[i] *= Math.exp(-(t - T * 0.8) / 0.03); }
  normalize(o, 0.9);
  // right ear: same room, slightly different path
  const R = new Float32Array(o.length), r = rng(5);
  for (const [d, g] of [[0, 0.62], [0.0007 + r() * 0.001, 0.5], [0.0021 + r() * 0.002, -0.42], [0.0052 + r() * 0.003, 0.35]]) {
    const n = Math.floor(d * sr); for (let i = n; i < o.length; i++) R[i] += o[i - n] * g;
  }
  return { ir: [o, normalize(R, 0.9)], seconds: T };
}
