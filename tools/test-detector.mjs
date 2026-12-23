// Feeds the detector a made-up room (real voice files, claps, taps, breaths) and checks what it reports.
import { execFileSync } from 'node:child_process';
import { Detector, BLOCK } from '../room/detector.js';
import { roomFromClap, attempt, gate, stretch } from '../room/shape.js';
import { rng, noise, pink, addModes, fade, biquad } from '../src/dsp.js';
const sr = 48000, r = rng(3), N = sr * 24, x = pink(N, r).map((v) => v * 0.012);
const voice = (id) => new Float32Array(new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', '-i', `audio/voice/${id}.mp3`, '-f', 'f32le', '-ac', '1', '-ar', `${sr}`, '-'])).buffer);
const put = (y, t, g) => y.forEach((v, i) => { const k = Math.floor(t * sr) + i; if (k < N) x[k] += v * g; });
const hit = (tail) => { const o = new Float32Array(sr * 0.5); const c = fade(noise(sr * 0.006, r), sr, 0, 0.005); o.set(c); const n = noise(o.length, r); for (let i = 0; i < o.length; i++) o[i] += n[i] * 0.25 * Math.exp(-i / (sr * tail)); return o; };
const tap = () => { const o = new Float32Array(sr * 0.12); addModes(o, sr, 0, [[210, 1, 0.012], [480, 0.6, 0.008]], 1); return o; };
const want = [];
const say = (id, t) => { put(voice(id), t, 0.35); want.push(['voice', t]); };
say('n12', 2); say('n09', 4.5);
put(hit(0.09), 8, 0.7); want.push(['tap', 8]);
put(tap(), 11, 0.3); put(tap(), 11.28, 0.3); put(tap(), 11.55, 0.3); want.push(['tap', 11, 3]);
const br = biquad(noise(sr * 1.4, r), sr, 'bp', 900, 0.8); for (let i = 0; i < br.length; i++) br[i] *= Math.sin((Math.PI * i) / br.length) ** 1.5; put(br, 14, 0.12); want.push(['breath', 14]);
put(tap(), 18, 0.25); want.push(['tap', 18, 1]);
const d = new Detector(sr), got = []; d.onEvent = (e) => got.push(e);
for (let i = 0; i + BLOCK <= N; i += BLOCK) d.push(x.slice(i, i + BLOCK));
let bad = 0;
for (const g of got) console.log(g.kind.padEnd(7), 'at', g.t0.toFixed(2), 'dur', g.dur.toFixed(2), 'hits', g.hits, 'pitch', g.pitched.toFixed(2));
for (const [k, t, hits] of want) {
  const m = got.find((g) => g.kind === k && Math.abs(g.t0 - t) < 0.6);
  if (!m || (hits && m.hits !== hits)) { bad++; console.log('MISSING', k, t, hits ?? '', m ? `hits ${m.hits}` : ''); }
}
const clap = got.find((g) => Math.abs(g.t0 - 8) < 0.2), room = clap && roomFromClap(clap.x, sr, clap.floor);
console.log('room echo', room ? room.seconds.toFixed(2) + 's' : 'none', 'extra events', got.length - want.length);
const w = got.find((g) => g.kind === 'voice');
for (let s = 0; s < 4; s++) { const a = attempt(gate(w.x, sr, w.floor), sr, s); const nan = a.some((v) => !Number.isFinite(v)); console.log('attempt', s, (a.length / sr).toFixed(2) + 's', nan ? 'NaN!' : 'ok'); if (nan) bad++; }
console.log('stretch', (stretch(w.x, sr, 2).length / w.x.length).toFixed(2));
process.exit(bad || !room ? 1 : 0);
