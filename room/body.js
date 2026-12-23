// Sound output: the player's real room played back live, and everything that pretends to be in it.
import { Engine } from '../src/engine.js';
import { loopable, rms } from '../src/dsp.js';
import { roomIR } from '../src/sounds.js';
import { BLOCK, Detector } from './detector.js';
import { gate, setLoudness } from './shape.js';

const REAL = ['call1', 'call2', 'call3', 'breath1', 'breath2', 'breath3', 'breath4', 'door', 'buzz', 'lean',
  'step1', 'step2', 'step3', 'step4', 'step5', 'step6', 'step7'];
const LEVEL = { breath: 0.05, step: 0.12, lean: 0.05, buzz: 0.06, door: 0.09, call: 0.1 };

export class Body extends Engine {
  constructor(ctx) {
    super(ctx);
    // Final ceiling: whatever happens (a shout into the mic, a howl), output never passes 0.82.
    const n = 4097, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * 4, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.4 * Math.tanh((a - 0.8) / 0.4)); }
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 4, ratio: 20, attack: 0.002, release: 0.15 });
    this.master.disconnect();
    this.master.connect(limiter).connect(new GainNode(ctx, { gain: 0.25 })).connect(new WaveShaperNode(ctx, { curve })).connect(this.out);
    // the one loud moment goes around the limiter, straight to the ceiling
    this.hit = new GainNode(ctx, { gain: 0.25 });
    this.hit.connect(new WaveShaperNode(ctx, { curve })).connect(this.out);
  }
  async open(stream) {
    const { ctx } = this;
    this.stream = stream;
    this.ears = new Detector(ctx.sampleRate);
    const code = `registerProcessor('ears', class extends AudioWorkletProcessor {
      constructor() { super(); this.b = new Float32Array(${BLOCK}); this.i = 0; }
      process(inputs) { const x = inputs[0][0]; if (!x) return true;
        for (let k = 0; k < x.length; k++) { this.b[this.i++] = x[k];
          if (this.i === ${BLOCK}) { this.port.postMessage(this.b.slice()); this.i = 0; } }
        return true; } });`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    const mic = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
    const tap = new AudioWorkletNode(ctx, 'ears', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    tap.port.onmessage = (m) => { this.ears.masked = this.now < (this.fakeUntil ?? 0); this.ears.push(m.data); this.howl(); };
    mic.connect(tap);
    tap.connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination); // keeps the worklet running

    // live room: mic -> rumble filter -> delay -> level -> one filter per ear (someone standing there)
    const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 60 });
    this.lag = new DelayNode(ctx, { maxDelayTime: 4, delayTime: 0 });
    this.real = new GainNode(ctx, { gain: 0 });
    this.ear = [-1, 1].map((pan) => {
      const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.4 });
      const g = new GainNode(ctx, { gain: 1 });
      f.connect(g).connect(new StereoPannerNode(ctx, { pan })).connect(this.master);
      return { f, g };
    });
    mic.connect(hp).connect(this.lag).connect(this.real);
    for (const e of this.ear) this.real.connect(e.f);
    this.micGain = 3; this.realLevel = 0;
    const [l, r] = roomIR(ctx.sampleRate); this.setRoom(l, r);
  }

  async loadReal() {
    const { ctx } = this;
    this.buffers = {};
    await Promise.all(REAL.map(async (id) => {
      const res = await fetch(new URL(`../audio/real/${id}.mp3`, import.meta.url));
      if (!res.ok) throw new Error(`sound ${id}: ${res.status}`);
      const b = await ctx.decodeAudioData(await res.arrayBuffer()), x = b.getChannelData(0);
      if (rms(x) < 1e-5) throw new Error(`sound ${id} is silent`);
      this.buffers[id] = this.buffer(setLoudness(x, ctx.sampleRate, LEVEL[id.replace(/\d/, '')], 200));
    }));
  }

  setRoom(l, r) {
    const b = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate);
    b.copyToChannel(l, 0); b.copyToChannel(r, 1);
    this.reverb.buffer = b;
  }

  // ---- the live room ----------------------------------------------------
  setReal(level, s = 1) {
    this.realLevel = level;
    this.real.gain.cancelScheduledValues(this.now);
    this.real.gain.setTargetAtTime(level * this.micGain, this.now, Math.max(0.004, s / 3));
  }
  // Someone close to one ear blocks the room's treble there. side: 0 left, 1 right. amount 0..1
  shade(side, amount, s = 4) {
    const { f, g } = this.ear[side];
    f.frequency.setTargetAtTime(20000 * (1100 / 20000) ** amount, this.now, s / 3);
    g.gain.setTargetAtTime(1 - 0.35 * amount, this.now, s / 3);
  }
  // Change how late reality arrives. Done under cover of the recorded room so there is no click.
  async setLag(seconds) {
    const lvl = this.realLevel;
    this.fadeBed('air', this.airLevel, 0.15); this.setReal(0, 0.15);
    await this.wait(0.25);
    this.lag.delayTime.value = seconds;
    await this.wait(seconds + 0.05);
    this.setReal(lvl, 0.2); this.fadeBed('air', 0, 0.2);
    this.note(`reality is ${seconds}s late`);
  }
  // Record of the room with nobody in it.
  keepAir(x) {
    const loop = loopable(x, this.ctx.sampleRate, Math.min(1, x.length / this.ctx.sampleRate / 3));
    this.bed('air', { buffer: this.buffer(loop), inside: true });
    this.airLevel = this.micGain;
  }
  // The live room is swapped for the recording. The player's own sounds stop existing.
  goDeaf(s = 1.5) { this.note('the player is no longer in the room'); this.fadeBed('air', this.airLevel * 1.2, s); this.setReal(0, s); }

  // If headphones leak into the mic it could start to squeal. Turn the live room down at once.
  howl() {
    const hot = this.ears.level * this.micGain * this.realLevel > 0.45;
    this.hot = hot ? (this.hot ?? 0) + 1 : 0;
    if (this.hot > (0.7 * this.ctx.sampleRate) / BLOCK) { this.hot = 0; this.micGain *= 0.4; this.setReal(this.realLevel, 0.02); this.note('howl guard'); }
  }

  // ---- fakes ------------------------------------------------------------
  // Play something as if it happened in this room. Further away means more of the player's own echo.
  fake(src, o = {}) {
    const d = o.d ?? 1.5, b = typeof src === 'string' ? this.buffers[src] : src instanceof Float32Array ? this.buffer(src) : src;
    const h = this.play(b, { d, wet: o.near ? 0.03 : Math.min(0.9, 0.12 + d * 0.13), ...o });
    this.fakeUntil = Math.max(this.fakeUntil ?? 0, this.now + (o.delay ?? 0) + b.duration / (o.rate ?? 1) + 0.15);
    return h;
  }
  // The clap: the player's own, right behind the skull, with weight added underneath.
  slam(x) {
    const { ctx } = this, b = this.buffer(x), P = (o) => {
      const src = new AudioBufferSourceNode(ctx, { buffer: b, playbackRate: o.rate }), g = new GainNode(ctx, { gain: o.gain });
      src.connect(g); let n = g;
      if (o.az !== undefined) { n = new PannerNode(ctx, { panningModel: 'HRTF', refDistance: 1, positionX: Math.sin(o.az), positionZ: -Math.cos(o.az) }); g.connect(n); }
      n.connect(this.hit); if (o.az !== undefined) n.connect(new GainNode(ctx, { gain: 0.5 })).connect(this.reverb);
      src.start(this.now + o.t);
    };
    P({ rate: 1, gain: 2.4, az: Math.PI, t: 0 }); P({ rate: 0.94, gain: 1.8, az: Math.PI * 0.8, t: 0.007 });
    P({ rate: 1.05, gain: 1.8, az: -Math.PI * 0.8, t: 0.012 }); P({ rate: 0.42, gain: 1.5, t: 0.001 });
    this.fakeUntil = this.now + 1;
  }
  // Clean up one of the player's own sounds and give it a sensible level.
  mine(ev, loud = 0.1) { return setLoudness(gate(ev.x, this.ctx.sampleRate, ev.floor), this.ctx.sampleRate, loud); }

  stop() { this.stream?.getTracks().forEach((t) => t.stop()); super.stop(); }
}
