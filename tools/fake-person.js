// A pretend player in a pretend room, for testing: hum, a voice, claps, desk knocks, fidgeting.
//   (await import('/tools/fake-person.js')).sit()      add {silent:true} for someone who never does anything,
//   {speaker:true} for sound leaking from loudspeakers and then howling
export function sit({ silent = false, speaker = false } = {}) {
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(), out = c.createMediaStreamDestination(), sr = c.sampleRate;
    const make = (s, f) => { const b = c.createBuffer(1, Math.floor(s * sr), sr), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = f(i / sr, i); return b; };
    const rnd = () => Math.random() * 2 - 1;
    const play = (b, g = 1, t = 0, loop = false) => { const s = new AudioBufferSourceNode(c, { buffer: b, loop }); s.connect(new GainNode(c, { gain: g })).connect(out); s.start(c.currentTime + t); };
    play(make(3, () => rnd() * 0.0016), 1, 0, true);
    if (silent) return out.stream;
    const clap = make(0.5, (t) => rnd() * (Math.exp(-t / 0.004) + 0.2 * Math.exp(-t / 0.08)));
    const knock = make(0.12, (t) => Math.sin(1320 * t) * Math.exp(-t / 0.012));
    const shuffle = make(0.9, (t) => rnd() * Math.sin((Math.PI * t) / 0.9) * (0.5 + 0.5 * Math.sin(40 * t)));
    const v = {}; for (const k of ['n12', 'n09', 'n31']) v[k] = await c.decodeAudioData(await (await fetch(`/audio/voice/${k}.mp3`)).arrayBuffer());
    let last = '';
    setInterval(() => {
      const text = document.getElementById('main').textContent; if (text === last) return; last = text;
      if (speaker && /Checking/.test(text)) for (let i = 0; i < 14; i++) play(knock, 0.4, 1 + i * 0.25);
      if (speaker && /Clap/.test(text)) play(make(3, (t) => 0.95 * Math.sin(6000 * t)), 1, 1.5);
      if (/your name/.test(text)) play(v.n12, 0.12, 1);
      if (/right here/.test(text)) play(v.n09, 0.12, 1);
      if (/please/.test(text)) play(v.n31, 0.12, 1);
      if (/Clap/.test(text)) play(clap, 0.5, 1);
      if (/take the headphones/.test(text)) play(shuffle, 0.08, 5);
    }, 60);
    let n = 0;
    setInterval(() => { // fidgets, once the text has gone
      if (last !== '') return;
      n++;
      if (n % 4 === 1) play(shuffle, 0.05);
      if (n % 4 === 2) { play(knock, 0.12); play(knock, 0.12, 0.3); }
      if (n % 4 === 3) play(v.n09, 0.1);
    }, 6500);
    return out.stream;
  };
}
export function report() {
  const db = (v) => Math.round(20 * Math.log10(v + 1e-6)), { log, trace } = window.psy;
  const nan = trace.filter((r) => r.some((v) => !Number.isFinite(v))).length;
  const lines = log.map(([t, w], i) => {
    const seg = trace.filter((r) => r[0] >= t && r[0] < Math.max(t + 0.3, log[i + 1]?.[0] ?? t + 3)), m = (k) => (seg.length ? db(Math.max(...seg.map((r) => r[k]))) : '-');
    return `${t} ${w} [${m(1)}/${m(2)} pk${m(3)}]`;
  });
  return `t=${window.psy.now.toFixed(1)} nan=${nan} maxpeak=${Math.max(...trace.map((r) => r[3])).toFixed(2)} ${document.body.className}\n${lines.join('\n')}`;
}
