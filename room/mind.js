// What is in the room with you, and how it learns. Every sound it makes was yours first,
// apart from a few household recordings.
import { Stopped } from '../src/engine.js';
import { rng, whisperize } from '../src/dsp.js';
import { attempt, roomFromClap, loudness, setLoudness } from './shape.js';

export class Mind {
  constructor(body, show, seed = (Math.random() * 1e9) | 0) {
    this.b = body; this.show = show; this.r = rng(seed);
    this.lib = { name: null, here: null, go: null, clap: null, bits: [] };
    this.stepN = 0; this.on = {};
    body.ears.onEvent = (ev) => {
      body.note(`heard ${ev.kind} x${ev.hits}${ev.masked ? ' (over a fake)' : ''}`);
      if (!ev.masked && ev.kind !== 'breath') { this.lib.bits.push(ev); if (this.lib.bits.length > 24) this.lib.bits.shift(); }
      this.on.event?.(ev);
    };
  }
  get sr() { return this.b.ctx.sampleRate; }
  pick(list) { return list[Math.floor(this.r() * list.length)]; }
  // Run something alongside the chapter. It ends quietly when the game stops.
  side(fn) { return fn().catch((e) => { if (!(e instanceof Stopped)) { console.error(e); this.b.note(`ERROR ${e.message}`); } }); }

  async run({ from = 0, to = 6 } = {}) {
    const all = [this.calibrate, this.trust, this.copy, this.company, this.gone, this.allOfYou, this.after];
    for (let i = 0; i < all.length; i++) {
      if (i > to) return;
      if (i > 0 && i < from) continue; // calibration always runs: nothing works without it
      this.b.note(`== ${all[i].name}`);
      if (i === from && from > 1) { this.b.setReal(1.4, 0.5); }
      await all[i].call(this);
    }
  }

  // ---- 0. a boring microphone check, which is where it gets its voice ----
  async ask(text, kinds, timeout = 9) {
    const { b } = this, { ears } = b, t0 = ears.time;
    this.show(text);
    const good = () => ears.events.filter((e) => e.t0 > t0 + 0.15 && kinds.includes(e.kind) && !e.masked);
    if (!await b.until(() => good().length > 0, timeout)) return null;
    await b.until(() => !ears.cur && ears.quietFor > 0.75, 4);
    const g = good(), a = g[0], z = g.at(-1), x = ears.slice(a.t0, z.t1);
    return { ...a, x, t1: z.t1, level: loudness(x, this.sr), floor: ears.floor };
  }

  async calibrate() {
    const { b } = this, { ears } = b, L = this.lib;
    this.show('Checking your headphones.');
    await b.wait(1.6);
    for (let tries = 0; ; tries++) {
      const before = Math.max(ears.floor, 1e-4); let top = 0;
      for (let i = 0; i < 3; i++) { b.fake('step1', { inside: true, gain: 1.4, delay: i * 0.3 }); }
      await b.until(() => { top = Math.max(top, ears.level); return false; }, 1.2);
      b.note(`leak ${(top / before).toFixed(1)}x`);
      if (top < before * 12 || top < 0.004) break;
      if (tries === 2) { b.micGain = 0.6; b.quietMic = true; break; }
      this.show('That is coming out of a speaker. Put headphones on.');
      await b.wait(6);
      this.show('Checking again.'); await b.wait(1);
    }
    b.setReal(1, 3);
    await b.wait(0.8);
    L.name = await this.ask('Microphone check, 1 of 4. Say your name.', ['voice'])
      ?? await this.ask('A little louder. Say your name.', ['voice', 'move']);
    if (L.name && !b.quietMic) {
      // comfortable speech level, but never a wall of hiss
      b.micGain = Math.max(0.5, Math.min(0.05 / L.name.level, 0.007 / Math.max(1e-5, ears.floor), 14));
      b.note(`mic gain ${b.micGain.toFixed(2)}`);
      b.setReal(1, 1);
    }
    L.here = await this.ask('2 of 4. Say: I’m right here.', ['voice']);
    L.go = await this.ask('3 of 4. Say: please don’t go.', ['voice']);
    L.clap = await this.ask('4 of 4. Clap once.', ['tap', 'move', 'voice']);
    if (L.clap) {
      // keep only the clap itself: it has to land on the instant it is played
      const x = L.clap.x; let p = 0;
      for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[p])) p = i;
      L.clap.x = x.slice(Math.max(0, p - Math.floor(this.sr * 0.004)), p + Math.floor(this.sr * 0.6)); L.clap.gaps = [];
      const room = roomFromClap(L.clap.x, this.sr, L.clap.floor);
      if (room) { b.setRoom(...room.ir); b.note(`learned the room, echo ${room.seconds.toFixed(2)}s`); }
    }
    this.show('Now sit still. Measuring the room.');
    const t = ears.time; await b.wait(8);
    b.keepAir(ears.quietest(4, ears.time - t));
    L.bits = L.bits.filter((e) => e.kind !== 'voice'); // only incidental sounds: chair, clothes, desk
    this.words = {};
    for (const k of ['name', 'here', 'go']) if (L[k]) this.words[k] = b.mine(L[k], 0.1);
    this.show('Good. Eyes open or closed. It makes no difference.');
    await b.wait(4);
    this.show('');
  }

  // Its attempts at your name, better each time.
  tryName(stage, o) {
    const w = this.words?.name;
    if (!w) return null;
    this.b.note(`says your name, attempt ${stage}`);
    return this.b.fake(setLoudness(attempt(w, this.sr, stage, 1 + stage), this.sr, 0.1), o);
  }
  sayAs(word, o) {
    const w = this.words?.[word];
    this.b.note(`your voice: ${word}${w ? '' : ' (never recorded)'}`);
    return this.b.fake(w ?? 'call3', o);
  }
  step(az, d, gain = 1) {
    this.stepN = (this.stepN % 7) + 1;
    return this.b.fake(`step${this.stepN}`, { az, d, y: -1.1, gain, rate: 0.92 + this.r() * 0.12 });
  }
  async quiet(s, max = 12) { return this.b.until(() => this.b.ears.quietFor > s, max); }

  // ---- 1. nothing happens. it is only your room, slightly too clear -------
  async trust() {
    const { b } = this;
    b.setReal(1.5, 12);
    await b.wait(19);
    await this.quiet(1, 6);
    b.note('front door, another room');
    b.fake('door', { az: 205, d: 5, gain: 1.5, lp: 750, wet: 1 });
    b.shade(0, 0.35, 14);
    await b.wait(12);
  }

  // ---- 2. your own sounds come back ---------------------------------------
  async copy() {
    const { b, lib } = this, behind = [165, -160, 140, -128, 178];
    const end = b.now + 62;
    let queue = [], taps = null, answers = 0, echoes = 0, lastDone = b.now;
    this.on.event = (ev) => {
      if (ev.masked) return;
      if (ev.kind === 'tap') { // a knock on the desk gets an answer
        if (taps && ev.t0 - taps.last < 1.3) { taps.gaps.push(ev.t0 - taps.last, ...ev.gaps); } else taps = { gaps: [...ev.gaps], ev };
        taps.last = ev.t0 + ev.gaps.reduce((s, g) => s + g, 0); taps.at = b.now;
      } else if (ev.dur > 0.12) queue.push({ ev, at: b.now + 4.5 + this.r() * 3.5 });
    };
    const oneTap = (ev) => { // just the first hit of the pattern
      const x = b.mine(ev, 0.13), n = Math.floor(this.sr * Math.min(0.3, (ev.gaps[0] ?? 0.4) * 0.8 + 0.03));
      return x.slice(0, n);
    };
    const mumble = [22, 45]; let called = false, buzzed = false; const t0 = b.now;
    while (b.now < end) {
      await b.wait(0.1);
      const t = b.now - t0;
      if (taps && b.now - taps.at > 1.5) {
        const p = taps; taps = null; answers++;
        const gaps = answers > 1 ? [...p.gaps, 0.55] : p.gaps; // the second time, one knock too many
        const x = oneTap(p.ev); let d = 0;
        b.note(`answers your knock, ${gaps.length + 1}`);
        this.tapSound = x;
        for (const g of [0, ...gaps]) { d += g; b.fake(x, { az: 150, d: 2.2, delay: d }); }
        lastDone = b.now + d;
      }
      if (queue.length && b.now > queue[0].at) {
        if (b.ears.quietFor > 0.7) {
          const { ev } = queue.shift(); queue = queue.slice(-1);
          echoes++; b.note(`repeats your ${ev.kind}`);
          b.fake(b.mine(ev, 0.09), { az: behind[echoes % behind.length], d: Math.max(0.9, 2.6 - echoes * 0.3) });
          lastDone = b.now;
        }
      }
      if (b.now - lastDone > 13 && lib.bits.length) { // the player is sitting very still: use something old
        const ev = this.pick(lib.bits); echoes++;
        b.note(`replays an old ${ev.kind}`);
        b.fake(b.mine(ev, 0.09), { az: behind[echoes % behind.length], d: 2 }); lastDone = b.now;
      }
      if (mumble.length && t > mumble[0] && b.ears.quietFor > 1.2) {
        mumble.shift(); this.tryName(0, { az: mumble.length ? -142 : 160, d: mumble.length ? 4 : 3, gain: 0.55 }); lastDone = b.now;
      }
      if (!buzzed && t > 12 && b.ears.quietFor > 1) { buzzed = true; b.note('phone'); b.fake('buzz', { az: 38, d: 0.9, y: -0.5, wet: 0.25 }); }
      if (!called && t > 34 && b.ears.quietFor > 0.8) { called = true; b.note('someone calls you'); b.fake('call1', { az: 160, d: 4.5, gain: 2.2, lp: 1000, wet: 1 }); lastDone = b.now; }
    }
    this.on.event = null;
    await this.quiet(1.5, 6);
    // now it goes first
    b.note('knocks first');
    const x = this.tapSound ?? (lib.clap ? oneTap(lib.clap) : null);
    for (const d of [0, 0.42]) b.fake(x ?? 'step3', { az: 48, d: 0.9, y: -0.4, delay: d, lp: 5000 });
    await b.wait(4);
  }

  // ---- 3. it is standing next to you, and it freezes when you listen -------
  async company() {
    const { b } = this, S = { side: 0, on: true, breathing: null };
    const az = () => (S.side ? 96 : -96);
    b.shade(0, 0.85, 5); b.shade(1, 0, 5);
    // breathing that stops the moment you make a sound, and waits before it dares again
    const breathe = this.side(async () => {
      let i = 0;
      await b.wait(3);
      while (S.on) {
        await this.quiet(1.2 + this.r() * 1.8, 30);
        if (!S.on) break;
        i++; b.note('breathes beside you');
        const h = b.fake(`breath${1 + (i % 4)}`, { az: az(), d: 0.35, near: true, gain: 0.55 + Math.min(0.5, i * 0.05) });
        await b.until(() => h.ended || b.ears.loud || !S.on);
        if (!h.ended) { h.stop(0.05); b.note('holds its breath'); await b.wait(1.6); } else await b.wait(0.25 + this.r() * 0.5);
      }
    });
    // footsteps hidden under your own movement, always stopping one step too late
    const follow = this.side(async () => {
      let ang = 130, late = false;
      while (S.on) {
        await b.until(() => (b.ears.loud && b.now > (this.stepUntil ?? 0)) || !S.on);
        if (!S.on) break;
        late = true;
        while (S.on && (b.ears.quietFor < 0.3 || late)) {
          if (b.ears.quietFor >= 0.3) { late = false; await b.wait(0.28); b.note('one step too late'); }
          ang += 14; this.step(ang, 1.7, late ? 0.8 : 1.15);
          await b.wait(0.42);
        }
        this.stepUntil = b.now + 2.5;
      }
    });
    let spoke = false;
    this.on.event = (ev) => { if (ev.kind === 'voice') spoke = true; };
    await b.wait(16);
    await this.quiet(1, 5); this.tryName(1, { az: -150, d: 2.4, gain: 0.8 });
    await b.until(() => spoke, 12);
    if (spoke) await b.wait(1.4);
    await this.quiet(0.8, 5);
    b.note('who are you talking to?');
    b.fake('call2', { az: 172, d: 3, gain: 1.6, lp: 2600, wet: 0.7 });
    await b.wait(6);
    // it changes sides without a sound
    b.shade(0, 0, 1.2); await b.wait(1.5); S.side = 1; b.shade(1, 0.9, 1.5);
    await b.wait(11);
    await this.quiet(0.8, 5); this.tryName(2, { az: 128, d: 1.1, gain: 0.9 });
    await b.wait(5);
    S.on = false; this.on.event = null;
    await Promise.all([breathe, follow]);
    await b.wait(1);
    b.note('leans in'); await b.fake('lean', { az: 88, d: 0.3, near: true, gain: 1.1 }).done();
    b.shade(1, 0, 0.3);
    await b.wait(2);
  }

  // ---- 4. your room stops including you -----------------------------------
  async gone() {
    const { b } = this;
    await this.quiet(0.5, 5); await b.setLag(0.24); await b.wait(9);
    await this.quiet(0.6, 6); await b.setLag(0.85); await b.wait(10);
    await this.quiet(1.1, 6); b.goDeaf(1.2);
    await b.wait(4);
    const t = b.ears.time;
    await b.until(() => b.ears.lastLoud > t, 11); // the first sound you make that does not arrive
    await b.wait(1.1);
    this.b.note('finally gets it right');
    await this.tryName(3, { az: 8, d: 1.3, gain: 1 })?.done();
    await b.wait(3.2);
    await this.sayAs('here', { az: 0, d: 1.1 }).done();
    await b.wait(1.6);
    for (let i = 0; i < 6; i++) { this.step(6 + i * 32, 1.5 - i * 0.12, 1.25); await b.wait(0.62 - i * 0.05); } // walks round behind you
    await b.wait(1.8);
    await this.sayAs('here', { az: 176, d: 0.45, gain: 0.85 }).done();
    await b.wait(1.5);
    await b.fake('call3', { az: 92, d: 0.3, near: true, gain: 0.9 }).done();
    b.fadeBed('air', 0, 4);
    await b.wait(4.5);
  }

  // ---- 5. the clap you gave it, then all of you at once --------------------
  async allOfYou() {
    const { b, lib } = this;
    b.setReal(0, 0.05); b.fadeBed('air', 0, 0.1);
    await b.wait(3);
    const t = b.ears.time;
    await b.until(() => b.ears.lastLoud > t, 6);
    await b.wait(0.12);
    b.note('CLAP');
    b.slam(lib.clap ? b.mine(lib.clap, 0.5) : setLoudness(b.buffers.step3.getChannelData(0), this.sr, 0.5));
    await b.wait(2.6);
    // everything it ever took from you, closing in
    const pool = [...Object.values(this.words ?? {}), ...Object.values(this.words ?? {}), ...lib.bits.slice(-8).map((e) => b.mine(e, 0.09))];
    if (!pool.length) pool.push('call3', 'breath1', 'call2');
    const T = 10, t0 = b.now;
    b.note(`all of you (${pool.length} sounds)`);
    while (b.now - t0 < T) {
      const u = (b.now - t0) / T, src = this.pick(pool);
      b.fake(src, { az: this.r() * 360, d: 3.2 * (1 - u) + 0.35, gain: 0.3 + 1.2 * u * u, rate: 0.72 + this.r() * 0.4, offset: 0 });
      await b.wait(0.55 * (1 - u) ** 1.6 + 0.045);
    }
    for (const h of [...b.live]) if (!h.src.loop) h.stop(0.006);
    b.note('nothing');
    await b.wait(3.5);
  }

  // ---- 6. it is over. take the headphones off ------------------------------
  async after() {
    const { b } = this;
    b.lag.delayTime.value = 0; b.shade(0, 0, 0.1); b.shade(1, 0, 0.1);
    b.setReal(1, 3);
    await b.wait(2.5);
    this.show('That was all of it. You can take the headphones off.');
    await b.wait(2);
    const t = b.ears.time;
    const moved = await b.until(() => b.ears.lastLoud > t && b.ears.level > b.ears.floor * 5, 22); // hands on the headphones
    b.note(moved ? 'reaching for them' : 'did not move');
    await b.wait(0.25);
    b.setReal(0, 0.05);
    const plea = this.words?.go;
    if (plea) b.fake(whisperize(plea, this.sr, rng(4)), { az: 84, d: 0.3, near: true, gain: 0.18, delay: 0.03 });
    await this.sayAs('go', { az: 92, d: 0.3, near: true, gain: 1.25 }).done();
    this.show('');
    await b.wait(3);
  }
}
