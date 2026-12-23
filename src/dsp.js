// Small DSP toolkit. Plain JS so the same code runs in the browser and in node.

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const buf = (sr, seconds) => new Float32Array(Math.ceil(sr * seconds));

export function noise(n, r) {
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = r() * 2 - 1;
  return o;
}

export function pink(n, r) {
  const o = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    o[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return o;
}

// RBJ biquad. `freq` may be a number or a function of the sample index.
export function biquad(x, sr, type, freq, q = 0.707) {
  const o = new Float32Array(x.length);
  const moving = typeof freq === 'function';
  let b0, b1, b2, a1, a2;
  const set = (f) => {
    const w = (2 * Math.PI * Math.min(Math.max(f, 10), sr * 0.45)) / sr;
    const c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 = (-2 * c) / a0; a2 = (1 - al) / a0;
  };
  set(moving ? freq(0) : freq);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    if (moving && (i & 31) === 0) set(freq(i));
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
    o[i] = y;
  }
  return o;
}

// Struck object: a sum of decaying sine modes [freq, amp, decaySeconds].
export function addModes(o, sr, at, modes, gain = 1) {
  const start = Math.floor(at * sr);
  for (const [f, a, d] of modes) {
    const n = Math.min(o.length - start, Math.floor(d * 7 * sr));
    const w = (2 * Math.PI * f) / sr;
    for (let i = 0; i < n; i++) {
      const attack = Math.min(1, i / (sr * 0.0006));
      o[start + i] += gain * a * attack * Math.sin(w * i) * Math.exp(-i / (d * sr));
    }
  }
}

export function mix(o, x, gain = 1, at = 0) {
  const n = Math.min(x.length, o.length - at);
  for (let i = 0; i < n; i++) o[at + i] += x[i] * gain;
  return o;
}

export function peak(x) {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]));
  return p;
}

export function rms(x, from = 0, to = x.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

export function normalize(x, to = 0.9) {
  const p = peak(x) || 1;
  for (let i = 0; i < x.length; i++) x[i] *= to / p;
  return x;
}

export function fade(x, sr, inS, outS) {
  const a = Math.floor(inS * sr), b = Math.floor(outS * sr);
  for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a;
  for (let i = 0; i < b && i < x.length; i++) x[x.length - 1 - i] *= i / b;
  return x;
}

// Fold the tail over the head (equal power) so a buffer loops without a click.
export function loopable(x, sr, crossS = 1) {
  const c = Math.floor(crossS * sr), n = x.length - c;
  const o = x.slice(0, n);
  for (let i = 0; i < c; i++) {
    const t = i / c;
    o[i] = x[i] * Math.sqrt(t) + x[n + i] * Math.sqrt(1 - t);
  }
  return o;
}

export function reverse(x) { return x.slice().reverse(); }

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

// Turn a voice into a whisper: keep the spectral envelope (the words), throw the
// pitch away and drive the envelope with noise instead.
export function whisperize(x, sr, r) {
  const N = 1024, H = 256;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const src = noise(x.length + N, r), o = new Float32Array(x.length + N);
  const half = Math.max(2, Math.round((220 * N) / sr)); // smooth over ~±220 Hz
  for (let p = 0; p + N < x.length; p += H) {
    const re = new Float32Array(N), im = new Float32Array(N);
    const nr = new Float32Array(N), ni = new Float32Array(N);
    for (let i = 0; i < N; i++) { re[i] = x[p + i] * win[i]; nr[i] = src[p + i] * win[i]; }
    fft(re, im); fft(nr, ni);
    const mag = new Float32Array(N / 2 + 1);
    for (let k = 0; k <= N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    for (let k = 0; k <= N / 2; k++) {
      let s = 0, c = 0;
      for (let j = Math.max(0, k - half); j <= Math.min(N / 2, k + half); j++) { s += mag[j]; c++; }
      const f = (k * sr) / N;
      const tilt = Math.min(1, f / 500) * (1 + Math.min(2.5, f / 2500)); // whispers have little bass
      const g = (s / c) * tilt;
      nr[k] *= g; ni[k] *= g;
      if (k > 0 && k < N / 2) { nr[N - k] = nr[k]; ni[N - k] = -ni[k]; }
    }
    // inverse FFT through conjugation
    for (let i = 0; i < N; i++) ni[i] = -ni[i];
    fft(nr, ni);
    for (let i = 0; i < N; i++) o[p + i] += (nr[i] / N) * win[i];
  }
  return normalize(o.slice(0, x.length), 0.8);
}

// Cut silence from both ends of a recording. Returns null if nothing was said.
export function trimSpeech(x, sr) {
  const h = Math.floor(sr * 0.02), e = [];
  for (let i = 0; i + h < x.length; i += h) e.push(rms(x, i, i + h));
  const floor = e.slice().sort((a, b) => a - b)[Math.floor(e.length * 0.15)] || 0;
  const top = Math.max(...e);
  if (top < 0.008 || top < floor * 5) return null;
  const th = Math.max(floor * 2.5, top * 0.08);
  const first = e.findIndex((v) => v > th);
  let last = e.length - 1;
  while (last > first && e[last] < th) last--;
  if ((last - first) * 0.02 < 0.5) return null;
  const o = x.slice(Math.max(0, first - 6) * h, Math.min(e.length, last + 10) * h);
  return fade(normalize(o, 0.8), sr, 0.03, 0.08);
}
