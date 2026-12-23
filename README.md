# Psychosis

Audio-only horror that uses the player's own room. About five minutes, black screen, headphones (wired is best) and a microphone.

**Play: https://black-sys-dot.github.io/psychosis/** (press any key to start, **Esc** to stop)

The first version, The Other Voice, is at https://black-sys-dot.github.io/psychosis/v1/

To run it locally:

    python3 -m http.server 8642 --bind 127.0.0.1

then open http://localhost:8642

The microphone is live the whole time. Everything stays in memory in the browser: nothing is saved or sent.

SPOILERS BELOW

## Chapters (`room/mind.js`)
0. **calibrate**: a dull microphone check that collects your name, "I'm right here", "please don't go" and a clap. The clap's tail gives the echo of your real room, which every fake sound then uses.
1. **trust**: only your real room, live, slightly too clear. A front door opens somewhere else.
2. **copy**: your own sounds return from behind. Knocks are answered, then answered wrongly, then come first.
3. **company**: someone beside one ear. It holds its breath when you make a sound, and its steps hide under yours.
4. **gone**: reality arrives late, then without you in it.
5. **allOfYou**: silence, your own clap, then everything it took.
6. **after**: "You can take the headphones off."

| File | What it is |
|---|---|
| `room/detector.js` | Hears the room, cuts out each sound and labels it voice, knock, breath or movement |
| `room/shape.js` | Learns to say your name, takes the room echo from a clap |
| `room/body.js` | Live room, delay, fake sounds, safety limits |
| `room/mind.js` | What it does and when |
| `audio/real/` | Household sounds from ElevenLabs |
| `src/`, `v1/`, `audio/voice/` | Shared audio code and the first version |

## Testing
- `node tools/test-detector.mjs` checks the listening code.
- `?debug&mute` runs silently and logs. `&from=3&to=3` plays the mic check plus chosen chapters.
- `tools/fake-person.js` is a pretend player for that page.
