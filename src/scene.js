// "The Other Voice". Lines are listed in SCRIPT.md.
import { It } from './engine.js';

export const VOICES = [
  ...Array.from({ length: 36 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 12 }, (_, i) => `w${String(i + 1).padStart(2, '0')}`),
];

// from/to/heard are for testing: start or finish at a chapter instead of playing it all.
export async function play(e, { replay = false, from = 0, to = 4, heard = false } = {}) {
  const it = new It(e), S = { replay, heard };
  const chapters = [settle, twoBreaths, firstChoice, goesWrong];
  if (from > 0) {
    e.breathing = true;
    if (from < 4) {
      room(e); warm(e);
      e.fadeBed('room', 0.07, 1); e.fadeBed('rain', 0.4, 1); e.fadeBed('clock', 0.5, 1); e.fadeBed('pad', 0.13, 1);
    }
    if (from === 3) e.bed('dread', { pan: 0 });
  }
  for (let i = from; i < 4 && i <= to; i++) await chapters[i](e, it, S);
  if (to < 4) return 'partial';
  const held = await lastChoice(e, it, S);
  if (held) await endingHeld(e, it, S); else await endingLetGo(e, it, S);
  return held ? 'held' : 'letgo';
}

function room(e) {
  e.bed('room', { inside: true });
  e.bed('rain', { az: -75, d: 2.2, wet: 0.12 });
  e.bed('clock', { az: 72, d: 2, wet: 0.3 });
}
function warm(e) {
  e.bed('pad', { pan: -0.7 });
  e.bed('pad', { pan: 0.7, offset: 5 });
}

async function settle(e, it, S) {
  e.note('== settle');
  room(e); warm(e);
  e.fadeBed('room', 0.07, 4); e.fadeBed('rain', 0.42, 5); e.fadeBed('pad', 0.13, 7);
  await e.wait(3); e.fadeBed('clock', 0.5, 4);
  await e.wait(3.5);
  await e.say('n01'); await e.wait(1.3);
  await e.say('n02'); await e.wait(1.8);
  if (S.replay) { await e.say('w01', { gain: 0.35 }); await e.wait(1.2); }
  await e.say('n03'); await e.wait(1);
  e.breathing = true;
  await e.say('n04');
  if (!await e.until(() => e.holding, 9)) {
    await e.say('n03'); await e.until(() => e.holding, 9);
  }
  await e.wait(2.4);
  await e.say('n05');
  await e.until(() => !e.holding, 8);
  await e.wait(2);
  await e.say('n06'); await e.wait(1.8);

  // hand the player the two sounds that will be taken away later
  const rain = e.speak('n07');
  await e.wait(2.2); e.fadeBed('rain', 0.75, 1.2);
  await rain.done(); await e.wait(1); e.fadeBed('rain', 0.4, 2);
  e.fadeBed('clock', 1, 0.8);
  await e.say('n08'); await e.wait(1.6); e.fadeBed('clock', 0.5, 2);
  await e.say('n09'); await e.wait(1.5);
  it.at(165, S.replay ? 1.3 : 2.6).creak(2, 0.75);
  await e.wait(3.6);

  const ask = e.speak('n10');
  await e.wait(4); e.openMic();
  await ask.done();
  S.you = await e.record(5);
  e.note(S.you ? 'got your voice' : 'no voice recorded');
  await e.say('n11'); await e.wait(2.2);
}

async function twoBreaths(e, it) {
  e.note('== two breaths');
  await e.say('n12');
  await e.until(() => e.holding, 8);
  await e.wait(2.6);
  await e.say('n13');
  await e.until(() => !e.holding, 7);
  await e.wait(1.5); // yours has nearly finished; this one has not
  const b = it.at(172, 1.5).breathe('Out', 0.95);
  await b.done(); await e.wait(1.3);
  await e.say('n14'); await e.wait(2.4);
  await e.say('w01'); await e.wait(1);
  await e.say('n15'); await e.wait(1.3);
  await e.say('w02'); await e.wait(2.2);
}

async function firstChoice(e, it, S) {
  e.note('== first choice');
  e.bed('dread', { pan: 0 });
  e.fadeBed('dread', 0.16, 9); e.bendBed('pad', 0.972, 16); e.fadeBed('pad', 0.1, 6);
  await e.say('n16');
  await e.until(() => e.holding, 8);
  e.startHeart(0.3);
  await e.wait(1);
  await it.at(140, 4.2).walk(168, 1.5, 5, 1.05);
  await e.wait(0.4);
  await e.say('w03'); await e.wait(0.5);
  it.at(176, 0.9).breathe('In', 0.8);
  await e.wait(1.8);
  await e.say('n17');
  let let_go = await e.until(() => !e.holding, 4.5);
  if (!let_go) { await e.say('n18'); let_go = await e.until(() => !e.holding, 2.5); }
  if (!let_go) { await e.say('n19'); let_go = await e.until(() => !e.holding, 2); }
  S.heard = let_go;
  e.note(let_go ? 'it heard you' : 'you defied her');
  if (let_go) {
    await e.wait(1.2);
    await it.at(172, 2.2).walk(178, 0.8, 4, 0.34); // quick now
    await e.wait(1);
    await e.say('n20'); await e.wait(0.6);
    await it.at(150, 0.45).breathe('Out', 1).done();
    await e.wait(0.6);
    await e.say('w05');
  } else {
    await it.at(178, 1).walk(120, 4.5, 5, 0.85);
    await e.wait(0.6);
    await e.say('w04');
    await e.until(() => !e.holding, 6);
  }
  e.heart.level = S.heard ? 0.34 : 0.2;
  await e.wait(2.4);
}

async function goesWrong(e, it, S) {
  e.note('== she goes wrong');
  if (!S.heard) e.stopHeart();
  e.fadeBed('dread', 0.24, 12); e.bendBed('pad', 0.93, 14);
  await e.say('n21'); await e.wait(1.8);
  await e.say('n22'); await e.wait(1.8);
  await e.say('n23'); await e.wait(1);
  await it.at(180, 0.4).breathe('Out', S.heard ? 1 : 0.7).done();
  await e.wait(1);
  await e.say('n24'); await e.wait(1.4);
  await e.say('n25'); await e.wait(1.4);
  await e.say('n26'); await e.wait(1.4);
  // the same "three", and each time she is standing somewhere else
  await e.say('n27'); await e.wait(1.4);
  await e.say('n27', { az: 95 }); await e.wait(1.4);
  await e.say('n27', { az: 180, d: 0.7 }); await e.wait(1);
  await e.say('w06', { az: 82 });
  e.fadeBed('dread', 0.34, 3);
  e.play('swell', { inside: true, gain: 0.55 });
  await e.wait(3.98);

  e.cut();
  await e.wait(1.2);
  e.bed('ringing', { inside: true }); e.fadeBed('ringing', 0.006, 4);
  await e.wait(4.8);
  e.note(S.you ? 'your voice, whispered' : 'w07');
  const you = S.you ? e.play(S.you.whisper, { az: 158, d: 0.5, near: true, gain: 0.9 }) : e.speak('w07', { az: 158, d: 0.5 });
  await you.done();
  await e.wait(4.2);
  // these skip the world's room sound on purpose: they should feel outside the recording
  e.note('knocks');
  e.play('knocks', { pan: 0.42, dry: true, gain: 0.8 });
  await e.wait(4.4);
  await e.say('n28', { wet: 0, d: 0.5 }); await e.wait(1.8);
  await e.say('n29', { wet: 0, d: 0.5 }); await e.wait(2);
}

// Runs while the player keeps holding. Returns false the moment they let go.
async function lastChoice(e, it) {
  e.note('== last choice');
  e.bed('room', { inside: true }); e.fadeBed('room', 0.06, 4);
  e.bed('dread', { pan: 0 }); e.fadeBed('dread', 0.26, 14);
  e.fadeBed('ringing', 0, 3);
  e.startHeart(0.3);
  await e.say('n30');
  if (!await e.until(() => e.holding, 8)) {
    await e.say('w08');
    if (!await e.until(() => e.holding, 6)) return false;
  }
  let line = null;
  const held = async (s) => !(await e.until(() => !e.holding, s));
  const say = async (id, o) => {
    line = e.speak(id, o);
    await e.until(() => line.ended || !e.holding);
    if (!e.holding) line.stop(0.03);
    return e.holding;
  };
  let circling = true;
  const circle = (async () => { // slow footsteps all the way round, closing in
    it.at(180, 2.6);
    for (let i = 0; circling && i < 40; i++) {
      it.az += 24; it.d = Math.max(0.8, it.d - 0.07); it.step(0.75);
      await e.wait(1.15);
    }
  })().catch(() => {});
  const script = async () => {
    if (!await held(1.2)) return false;
    if (!await say('w08')) return false;
    if (!await held(2.4)) return false;
    if (!await say('n31')) return false;
    if (!await held(3)) return false;
    if (!await say('n32', { d: 0.6 })) return false;
    if (!await held(2)) return false;
    if (!await say('n33', { d: 0.5 })) return false;
    if (!await held(1.6)) return false;
    // her voice stops being only hers
    e.fadeBed('dread', 0.42, 1.5);
    e.play('n34', { az: -150, d: 0.8, rate: 0.72, gain: 0.7 });
    e.play('n34', { az: 150, d: 0.8, rate: 0.81, gain: 0.7, delay: 0.05 });
    line = e.speak('n34', { d: 0.45, gain: 1.1 });
    return held(0.85);
  };
  const result = await script();
  circling = false;
  if (result) { e.cut(); } // mid-word
  void circle;
  return result;
}

async function endingLetGo(e, it, S) {
  e.note('== ending: let go');
  e.breathing = false;
  await e.wait(0.9);
  e.cut();
  await e.wait(3.2);
  await e.say('n35', { inside: true, gain: 1 });
  await e.wait(1.6);
  // one in each ear, not quite together
  e.play('n36', { pan: -0.95, gain: 0.85 });
  await e.play('n36', { pan: 0.95, gain: 0.85, rate: 0.965, delay: 0.09 }).done();
  await e.wait(1.2);
  it.at(-88, 0.3).breathe('In', 0.9);
  await e.wait(0.12);
  await it.at(88, 0.3).breathe('In', 0.9).done();
  await e.wait(0.5);
  if (S.you) { e.note('your voice'); await e.play(S.you.voice, { inside: true, gain: 0.9 }).done(); }
  else await e.say('w07', { inside: true, near: false });
  await e.wait(0.15);
  e.cut();
  await e.wait(2.5);
}

async function endingHeld(e, it) {
  e.note('== ending: held');
  await e.wait(3.4);
  await e.say('w09'); await e.wait(1.5);
  await e.say('w10');
  await e.until(() => !e.holding, 10);
  e.breathing = false;
  await e.wait(3);
  room(e); warm(e);
  e.fadeBed('clock', 0.5, 2); await e.wait(2);
  e.fadeBed('rain', 0.42, 5); e.fadeBed('room', 0.07, 4); await e.wait(3);
  // the whisperer has moved to where she used to sit
  await e.say('w11', { az: 0, d: 0.9, near: false, wet: 0.1 });
  e.fadeBed('pad', 0.13, 6); await e.wait(1.4);
  await e.say('w12', { az: 0, d: 0.9, near: false, wet: 0.1 });
  await e.wait(2.5);
  await e.fadeOut(5);
}
