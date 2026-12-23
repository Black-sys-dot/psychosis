import { Stopped } from '../src/engine.js';
import { Body } from './body.js';
import { Mind } from './mind.js';

const main = document.getElementById('main'), more = document.getElementById('more');
const params = new URLSearchParams(location.search), debug = params.has('debug');
const READY = 'Headphones on. Then press any key, or touch.';
let body = null, state = 'ready', full = false;
main.textContent = READY;

const show = (text) => { main.style.opacity = 0; setTimeout(() => { main.textContent = text; main.style.opacity = text ? 1 : 0; }, 250); };

async function begin() {
  state = 'starting'; more.hidden = true;
  const b = (body = new Body(new AudioContext({ latencyHint: 'interactive' })));
  if (debug) { window.psy = b; trace(b); }
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => { full = true; }).catch(() => {});
  let lock = null, problem = null;
  try {
    main.textContent = 'It needs to hear your room.';
    await b.ctx.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    }).catch((e) => { problem = 'It needs the microphone. Without it there is nothing here.'; throw e; });
    if (b.stopped) { stream.getTracks().forEach((t) => t.stop()); throw new Stopped(); }
    await Promise.all([b.open(stream), b.loadReal()]);
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    document.body.classList.add('playing');
    state = 'playing';
    const mind = new Mind(b, show, debug ? 7 : undefined);
    if (debug) window.mind = mind;
    await mind.run(debug ? { from: +(params.get('from') ?? 0), to: +(params.get('to') ?? 6) } : {});
    b.note('end');
  } catch (e) {
    if (!(e instanceof Stopped) && !problem) { console.error(e); problem = `Something broke: ${e.message}`; b.note(problem); }
  }
  if (!b.stopped) b.stop();
  lock?.release?.().catch(() => {});
  if (full && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  full = false;
  document.body.classList.remove('playing');
  state = 'cooldown';
  setTimeout(() => { main.style.opacity = 1; main.textContent = problem ?? READY; more.hidden = false; state = 'ready'; }, 1200);
}
const halt = () => { if (state === 'playing' || state === 'starting') body.stop(); };

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return halt();
  if (e.ctrlKey || e.metaKey || e.altKey || /^(Shift|Control|Alt|Meta|Tab|F\d+|Audio.*|Media.*)$/.test(e.key)) return undefined;
  e.preventDefault();
  if (state === 'ready' && !e.repeat) begin();
  return undefined;
});
addEventListener('pointerdown', () => { if (state === 'ready') begin(); });
addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && full) { full = false; halt(); } });

// ?debug keeps a loudness trace; ?debug&mute also makes it silent.
function trace(b) {
  const p = b.ctx.createScriptProcessor(4096, 2, 2);
  b.trace = [];
  p.onaudioprocess = (ev) => {
    const L = ev.inputBuffer.getChannelData(0), R = ev.inputBuffer.getChannelData(1); let l = 0, r = 0, pk = 0;
    for (let i = 0; i < L.length; i++) { l += L[i] ** 2; r += R[i] ** 2; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
    b.trace.push([+b.now.toFixed(2), Math.sqrt(l / L.length), Math.sqrt(r / L.length), pk]);
  };
  if (params.has('mute')) b.out.disconnect();
  b.out.connect(p); p.connect(b.ctx.destination);
}
