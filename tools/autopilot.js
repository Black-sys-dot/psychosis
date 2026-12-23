// Plays the game by itself for testing. In a ?debug&mute page:
//   (await import('/tools/autopilot.js')).run('obey')   or 'defy'
export function run(mode) {
  const key = (t) => dispatchEvent(new KeyboardEvent(t, { key: ' ', code: 'Space', bubbles: true }));
  const press = ['n04', 'n12', 'n16', 'n30'];
  const lift = mode === 'obey' ? ['n05', 'n13', 'n17', 'n31'] : ['n05', 'n13', 'w04', 'w10'];
  let seen = 0;
  setInterval(() => {
    const L = window.psy?.log ?? [];
    for (; seen < L.length; seen++) {
      if (press.includes(L[seen][1])) setTimeout(key, 900, 'keydown');
      if (lift.includes(L[seen][1])) setTimeout(key, 1500, 'keyup');
    }
  }, 50);
  // stand-in microphone: 2.8 s of faint hiss, then somebody speaking
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(), d = c.createMediaStreamDestination();
    const b = await c.decodeAudioData(await (await fetch('/audio/voice/n09.mp3')).arrayBuffer());
    const n = c.createBuffer(1, c.sampleRate, c.sampleRate), x = n.getChannelData(0);
    for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.002;
    const hiss = new AudioBufferSourceNode(c, { buffer: n, loop: true });
    hiss.connect(d); hiss.start();
    const s = new AudioBufferSourceNode(c, { buffer: b });
    s.connect(d); s.start(c.currentTime + 2.8);
    return d.stream;
  };
}
// Loudest and quietest moments per logged event, in dBFS.
export function report() {
  const db = (v) => Math.round(20 * Math.log10(v + 1e-6)), { log, trace } = window.psy;
  return log.map(([t, w], i) => {
    const seg = trace.filter((r) => r[0] >= t && r[0] < (log[i + 1]?.[0] ?? t + 3));
    const m = (k) => (seg.length ? db(Math.max(...seg.map((r) => r[k]))) : '-');
    return `${t} ${w} [L${m(1)} R${m(2)} pk${m(3)}]`;
  });
}
