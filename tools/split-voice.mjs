// Cut a generated voice batch into one file per line, at the long pauses.
// node tools/split-voice.mjs audio/raw/n_a.mp3 n01,n02,...   [minimum pause in seconds]
// A trailing + joins a line with the segment after it (n16+ = two segments).
import { execFileSync, spawnSync } from 'node:child_process';
const [, , file, list, min = '0.9'] = process.argv;
const names = list.split(',');
const log = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', `silencedetect=n=-45dB:d=${min}`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const total = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }));
const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
const segs = []; let from = 0;
starts.forEach((s, i) => {
  if (s > 0.2) segs.push([from, s]);
  from = ends[i] ?? total;
});
if (total - from > 0.15) segs.push([from, total]);
names.forEach((n, i) => {
  if (!n.endsWith('+') || !segs[i + 1]) return;
  names[i] = n.slice(0, -1); segs[i][1] = segs[i + 1][1]; segs.splice(i + 1, 1);
});
console.log(`${file}: ${segs.length} segments for ${names.length} names`);
segs.forEach(([a, b], i) => console.log(' ', names[i] ?? '??', a.toFixed(2), b.toFixed(2), `${(b - a).toFixed(2)}s`));
if (segs.length !== names.length) process.exit(1);
segs.forEach(([a, b], i) => {
  const s = Math.max(0, a - 0.06), d = Math.min(total, b + 0.18) - s;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-af',
    `atrim=${s}:${s + d},asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st=${d - 0.12}:d=0.12`, '-ac', '1', '-ar', '44100', '-b:a', '128k', `audio/voice/${names[i]}.mp3`]);
  const out = `audio/voice/${names[i]}.mp3`;
  const v = spawnSync('ffmpeg', ['-hide_banner', '-i', out, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const peak = Number(v.match(/max_volume: (-?[\d.]+)/)?.[1] ?? -99);
  console.log(`  ${names[i]} peak ${peak} dB`);
  if (peak < -30) { console.error(`${names[i]} came out silent`); process.exitCode = 1; }
});
