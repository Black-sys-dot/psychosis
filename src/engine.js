// Audio engine: places sounds around the listener's head (HRTF), voices, player breath, mic.
import { renderAll, roomIR } from './sounds.js';
import { rng, rms, trimSpeech, whisperize } from './dsp.js';

export class Stopped extends Error {}

const RAD = Math.PI / 180;
// az: 0 front, 90 right, 180 behind, -90 left
const xz = (az, d) => [Math.sin(az * RAD) * d, -Math.cos(az * RAD) * d];

// Browsers slow setTimeout to once a second in hidden tabs. A worker's timer is not slowed,
// so scares stay on time even if the window is covered.
const tick = (() => {
  let waiting = [];
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 20)'], { type: 'text/javascript' })));
  w.onmessage = () => { const now = waiting; waiting = []; now.forEach((f) => f()); };
  return () => new Promise((r) => waiting.push(r));
})();

export class Engine {
  constructor(ctx) {
    this.ctx = ctx;
    this.stopped = false;
    this.log = [];
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 4, ratio: 20, attack: 0.002, release: 0.15 });
    this.out = new GainNode(ctx, { gain: 0.68 }); // undo the compressor's automatic make-up gain
    this.master = new GainNode(ctx, { gain: 1 });
    this.master.connect(limiter).connect(this.out).connect(ctx.destination);
    this.world = new GainNode(ctx, { gain: 1 }); // everything that can be cut to silence
    this.world.connect(this.master);
    this.reverb = new ConvolverNode(ctx);
    this.reverb.connect(new GainNode(ctx, { gain: 0.9 })).connect(this.world);
    this.beds = {};
    this.live = new Set();
    this.hold = { on: false, since: 0 };
    this.heart = { on: false, next: 0, level: 0 };
  }

  async load(voiceIds, base = new URL('../audio/voice/', import.meta.url).href) {
    const { ctx } = this, sr = ctx.sampleRate;
    this.buffers = {};
    for (const [k, x] of Object.entries(renderAll(sr))) this.buffers[k] = this.buffer(x);
    const [l, r] = roomIR(sr);
    const ir = ctx.createBuffer(2, l.length, sr);
    ir.copyToChannel(l, 0); ir.copyToChannel(r, 1);
    this.reverb.buffer = ir;
    await Promise.all(voiceIds.map(async (id) => {
      const res = await fetch(`${base}${id}.mp3`);
      if (!res.ok) throw new Error(`voice ${id}: ${res.status}`);
      const b = await ctx.decodeAudioData(await res.arrayBuffer());
      if (rms(b.getChannelData(0)) < 1e-4) throw new Error(`voice ${id} is silent`);
      this.level(b.getChannelData(0), sr);
      this.buffers[id] = b;
    }));
  }

  buffer(x) {
    const b = this.ctx.createBuffer(1, x.length, this.ctx.sampleRate);
    b.copyToChannel(x, 0);
    return b;
  }

  // Bring a line to the same loudness as the others, measured on the spoken parts only.
  level(x, sr, target = 0.11) {
    const h = Math.floor(sr * 0.03), e = [];
    for (let i = 0; i + h < x.length; i += h) e.push(rms(x, i, i + h));
    const top = Math.max(...e), on = e.filter((v) => v > top * 0.15);
    const now = Math.sqrt(on.reduce((s, v) => s + v * v, 0) / on.length);
    const g = Math.min(target / now, 8);
    for (let i = 0; i < x.length; i++) x[i] *= g;
  }

  get now() { return this.ctx.currentTime; }
  note(what) { this.log.push([+this.now.toFixed(2), what]); }

  // ---- time -------------------------------------------------------------
  async until(test, seconds = Infinity) {
    const end = this.now + seconds;
    for (;;) {
      if (this.stopped) throw new Stopped();
      if (test()) return true;
      if (this.now >= end) return false;
      await tick();
    }
  }
  wait(seconds) { return this.until(() => false, seconds); }

  // ---- playing ----------------------------------------------------------
  // opts: az, d (metres), gain, wet, rate, near (whisper proximity), inside (centre of the head),
  //       pan (plain stereo, for sounds meant to be outside the fiction), dry, delay, loop, to:{az,d,s}
  play(id, o = {}) {
    const { ctx } = this;
    const buf = typeof id === 'string' ? this.buffers[id] : id;
    const src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: !!o.loop, playbackRate: o.rate ?? 1 });
    const g = new GainNode(ctx, { gain: o.gain ?? 1 });
    const dest = o.dry ? this.master : this.world;
    const t = this.now + (o.delay ?? 0);
    let node = src, pan = null;
    if (o.lp) node = node.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: o.lp }));
    if (o.near) { // a mouth at the ear: more bass, more air
      node = node.connect(new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 220, gain: 5 }));
      node = node.connect(new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 5000, gain: 4 }));
    }
    node = node.connect(g);
    if (o.inside) node.connect(dest);
    else if (o.pan !== undefined) node.connect(new StereoPannerNode(ctx, { pan: o.pan })).connect(dest);
    else {
      const [x, z] = xz(o.az ?? 0, o.d ?? 1);
      pan = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1, rolloffFactor: 1,
        positionX: x, positionY: o.y ?? 0, positionZ: z });
      node.connect(pan).connect(dest);
      if (o.near) { // extra level difference between the ears that HRTF alone does not give
        node.connect(new GainNode(ctx, { gain: 0.55 })).connect(new StereoPannerNode(ctx, { pan: Math.sin((o.az ?? 0) * RAD) })).connect(dest);
      }
      if (o.to) this.glide(pan, o.az ?? 0, o.d ?? 1, o.to, t);
    }
    const wet = o.wet ?? (o.inside || o.pan !== undefined || o.dry ? 0 : o.near ? 0.03 : 0.2);
    if (wet) node.connect(new GainNode(ctx, { gain: wet })).connect(this.reverb);
    src.start(t, o.offset ?? 0);
    const h = { src, gain: g, pan, ended: false };
    src.onended = () => { h.ended = true; this.live.delete(h); };
    h.stop = (f = 0.02) => {
      g.gain.cancelScheduledValues(this.now);
      g.gain.setTargetAtTime(0, this.now, f / 3);
      try { src.stop(this.now + f * 2); } catch { /* already over */ }
    };
    h.done = () => this.until(() => h.ended);
    this.live.add(h);
    return h;
  }

  glide(pan, az0, d0, to, t) {
    const N = Math.max(2, Math.ceil(to.s * 12));
    for (let i = 0; i <= N; i++) {
      const u = i / N, [x, z] = xz(az0 + (to.az - az0) * u, d0 + (to.d - d0) * u);
      pan.positionX.linearRampToValueAtTime(x, t + to.s * u + 0.001);
      pan.positionZ.linearRampToValueAtTime(z, t + to.s * u + 0.001);
    }
  }

  // Looping background with a fader. Starts silent.
  bed(name, o = {}) {
    const h = this.play(o.buffer ?? name, { ...o, loop: true, gain: 0, offset: o.offset ?? 0 });
    (this.beds[name] ??= []).push(h);
    return h;
  }
  fadeBed(name, level, s = 2) {
    for (const h of this.beds[name] ?? []) {
      h.gain.gain.cancelScheduledValues(this.now);
      h.gain.gain.setTargetAtTime(level, this.now, s / 3);
    }
  }
  bendBed(name, rate, s) {
    for (const h of this.beds[name] ?? []) h.src.playbackRate.setTargetAtTime(rate, this.now, s / 3);
  }
  // Kill the whole world instantly, reverb tail included.
  cut() {
    this.note('CUT');
    for (const h of [...this.live]) h.stop(0.008);
    this.beds = {};
    this.heart.on = false;
    const w = this.world.gain;
    w.cancelScheduledValues(this.now);
    w.setTargetAtTime(0, this.now, 0.004);
    w.setValueAtTime(1, this.now + 0.9);
  }
  async fadeOut(s) {
    this.master.gain.setTargetAtTime(0, this.now, s / 4);
    await this.wait(s + 0.5);
  }

  // ---- voices -----------------------------------------------------------
  async say(id, o = {}) { const h = this.speak(id, o); await h.done(); return h; }
  speak(id, o = {}) {
    this.note(id);
    return id[0] === 'w'
      ? this.play(id, { az: -82, d: 0.3, near: true, gain: 0.95, ...o })
      : this.play(id, { az: 0, d: 0.9, gain: 1, wet: 0.1, ...o });
  }

  // ---- the player's breath ---------------------------------------------
  press() {
    if (this.hold.on || !this.breathing) return;
    this.hold = { on: true, since: this.now };
    this.note('hold');
    this.outBreath?.stop(0.1);
    this.inBreath = this.play('youIn', { inside: true, gain: 0.2, lp: 3200 });
  }
  release() {
    if (!this.hold.on) return;
    this.hold = { on: false, since: this.now };
    this.note('release');
    this.inBreath?.stop(0.1);
    this.outBreath = this.play('youOut', { inside: true, gain: 0.24, lp: 3000 });
  }
  get holding() { return this.hold.on; }

  // Heart: always yours, gets louder and faster the longer you hold.
  startHeart(level = 0.35) {
    this.heart.level = level;
    if (this.heart.on) return;
    this.heart = { on: true, level };
    (async () => {
      while (this.heart.on && !this.stopped) {
        const held = this.hold.on ? this.now - this.hold.since : 0;
        this.play('heart', { inside: true, gain: this.heart.level * Math.min(1.8, 1 + held / 14) });
        await this.wait(Math.max(0.52, 0.95 - held * 0.022));
      }
    })().catch((e) => { if (!(e instanceof Stopped)) throw e; });
  }
  stopHeart() { this.heart.on = false; }

  // ---- microphone -------------------------------------------------------
  async askMic() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop()); // reopened only for the one sentence
      this.micOk = true;
    } catch { this.micOk = false; }
    return this.micOk;
  }
  // Open early (it takes a moment), record later. Everything stays in memory.
  openMic() {
    this.micStream = this.micOk
      ? navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }).catch(() => null)
      : Promise.resolve(null);
  }
  async record(seconds) {
    const stream = await Promise.race([this.micStream, new Promise((r) => setTimeout(r, 1500, null))]);
    if (!stream) { await this.wait(seconds); return null; }
    try {
      const rec = new MediaRecorder(stream), parts = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const over = new Promise((r) => { rec.onstop = r; });
      rec.start();
      await this.wait(seconds);
      rec.stop(); await over;
      const b = await this.ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
      const said = trimSpeech(b.getChannelData(0).slice(), b.sampleRate);
      if (!said) return null;
      this.level(said, b.sampleRate);
      const hush = whisperize(said, b.sampleRate, rng(9));
      this.level(hush, b.sampleRate);
      return { voice: this.buffer(said), whisper: this.buffer(hush) };
    } catch (e) {
      if (e instanceof Stopped) throw e;
      return null;
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  }

  stop() {
    this.stopped = true;
    this.master.gain.cancelScheduledValues(this.now);
    this.master.gain.setTargetAtTime(0, this.now, 0.03);
    setTimeout(() => this.ctx.close().catch(() => {}), 400);
  }
}

// The thing in the room. It has a place, it walks, and it breathes.
export class It {
  constructor(engine) { this.e = engine; this.az = 180; this.d = 3; this.n = 0; }
  at(az, d) { this.az = az; this.d = d; return this; }
  step(gain = 0.9) {
    this.n++;
    this.e.play(`step${1 + (this.n % 5)}`, { az: this.az, d: this.d, y: -0.8, gain: gain * 1.1, wet: 0.35, rate: 0.95 + ((this.n * 7) % 10) / 100 });
  }
  async walk(az, d, steps, pace = 0.9) {
    const a0 = this.az, d0 = this.d;
    this.e.note(`it walks to ${az}deg ${d}m`);
    for (let i = 1; i <= steps; i++) {
      this.az = a0 + ((az - a0) * i) / steps; this.d = d0 + ((d - d0) * i) / steps;
      this.step();
      await this.e.wait(pace * (0.85 + 0.3 * ((this.n * 13) % 7) / 7));
    }
  }
  breathe(dir = 'Out', gain = 0.8) {
    this.e.note(`it breathes ${dir}`);
    const near = this.d < 0.7;
    return this.e.play(`it${dir}${1 + (this.n++ % 3)}`, { az: this.az, d: this.d, near, gain: gain * (near ? 0.75 : 1), wet: near ? 0.04 : 0.25 });
  }
  creak(i = 1, gain = 0.6) { this.e.note('creak'); return this.e.play(`creak${i}`, { az: this.az, d: this.d, y: -1, gain, wet: 0.4 }); }
}
