import { Engine, Stopped } from './engine.js';
import { play, VOICES } from './scene.js';

const main = document.getElementById('main'), more = document.getElementById('more');
const params = new URLSearchParams(location.search), debug = params.has('debug');
const READY = 'Headphones on. Eyes closed. Press any key, or touch.';
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

let engine = null, state = 'ready', inFullscreen = false;
const down = new Set();
main.textContent = READY;

async function begin() {
  if (state !== 'ready') return;
  state = 'starting';
  const e = (engine = new Engine(new AudioContext({ latencyHint: 'interactive' })));
  if (debug) { window.psy = e; tap(e); }
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => { inFullscreen = true; }).catch(() => {});
  let lock = null;
  try {
    main.textContent = 'You can say yes or no to the microphone.'; more.hidden = true;
    await e.ctx.resume();
    await Promise.all([e.askMic(), e.load(VOICES)]);
    if (e.stopped) throw new Stopped();
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    main.textContent = '';
    document.body.classList.add('playing');
    down.clear();
    state = 'playing';
    const ending = await play(e, {
      replay: !!store.get('psychosis.plays'),
      ...(debug && { from: +(params.get('from') ?? 0), to: +(params.get('to') ?? 4), heard: params.has('heard') }),
    });
    if (!debug) store.set('psychosis.plays', String(1 + Number(store.get('psychosis.plays') || 0)));
    e.note(`end:${ending}`);
    main.textContent = '';
  } catch (err) {
    if (!(err instanceof Stopped)) { console.error(err); main.textContent = `Something broke: ${err.message}`; }
  }
  if (!e.stopped) e.stop();
  lock?.release?.().catch(() => {});
  if (inFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  inFullscreen = false;
  document.body.classList.remove('playing');
  if (!main.textContent.startsWith('Something')) main.textContent = READY;
  more.hidden = false;
  state = 'cooldown'; // so a key still held at the end does not restart it
  setTimeout(() => { state = 'ready'; }, 1500);
}

function press(id) {
  if (state === 'ready') { begin(); return; }
  if (state !== 'playing') return;
  down.add(id); engine.press();
}
function lift(id) {
  if (!down.delete(id) || down.size) return;
  engine?.release();
}
function halt() { if (engine && (state === 'playing' || state === 'starting')) engine.stop(); }

const ignored = /^(Control|Alt|Meta|Shift|Tab|CapsLock|F\d+|Audio.*|Media.*|Brightness.*|PrintScreen|OS)$/;
addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') { halt(); return; }
  if (ignored.test(ev.key) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  ev.preventDefault();
  if (!ev.repeat) press(ev.code);
});
addEventListener('keyup', (ev) => lift(ev.code));
addEventListener('pointerdown', (ev) => press(`p${ev.pointerId}`));
addEventListener('pointerup', (ev) => lift(`p${ev.pointerId}`));
addEventListener('pointercancel', (ev) => lift(`p${ev.pointerId}`));
addEventListener('blur', () => { down.clear(); engine?.release(); });
addEventListener('contextmenu', (ev) => ev.preventDefault());
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && inFullscreen && state === 'playing') { inFullscreen = false; halt(); }
});

// ?debug: keep a loudness trace of what is really sent to the headphones. ?debug&mute: trace only, no sound.
function tap(e) {
  const p = e.ctx.createScriptProcessor(4096, 2, 2);
  e.trace = [];
  p.onaudioprocess = (ev) => {
    const L = ev.inputBuffer.getChannelData(0), R = ev.inputBuffer.getChannelData(1);
    let l = 0, r = 0, pk = 0;
    for (let i = 0; i < L.length; i++) { l += L[i] ** 2; r += R[i] ** 2; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
    e.trace.push([+e.now.toFixed(2), Math.sqrt(l / L.length), Math.sqrt(r / L.length), pk]);
  };
  if (location.search.includes('mute')) e.out.disconnect();
  e.out.connect(p); p.connect(e.ctx.destination);
}
