// Render every synthesised sound to WAV for listening and checking: node tools/render-sfx.mjs <outdir>
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderAll } from '../src/sounds.js';
import { peak, rms } from '../src/dsp.js';

const out = process.argv[2] || 'audio/sfx-preview', sr = 44100;
mkdirSync(out, { recursive: true });
const t0 = performance.now(), all = renderAll(sr);
console.log(`rendered in ${Math.round(performance.now() - t0)} ms`);
for (const [name, x] of Object.entries(all)) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36);
  b.writeUInt32LE(x.length * 2, 40);
  let bad = 0;
  for (let i = 0; i < x.length; i++) {
    if (!Number.isFinite(x[i])) bad++;
    b.writeInt16LE(Math.max(-1, Math.min(1, x[i] || 0)) * 32767, 44 + i * 2);
  }
  writeFileSync(join(out, `${name}.wav`), b);
  console.log(name.padEnd(9), `${(x.length / sr).toFixed(2)}s`, `peak ${peak(x).toFixed(2)}`, `rms ${rms(x).toFixed(3)}`, bad ? `BAD ${bad}` : '');
}
