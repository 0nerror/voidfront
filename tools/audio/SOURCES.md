# Where the sound comes from

Nothing here is taken from a film, a game or a commercial library. Everything recorded is public domain
(CC0 1.0), so no credit is owed, but it is deserved. The finished sounds in `public/audio` are built from these
by the scripts in this folder: layers of recordings and synthesis, retuned, filtered, distorted and put in a space.

## Recordings

| Source | By | Licence | Used for |
| --- | --- | --- | --- |
| [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios and contributors | CC0 | Strings, brass, woodwind, harp, percussion; gongs under large explosions |
| [VCSL](https://github.com/sgossner/VCSL) | Versilian Studios and contributors | CC0 | Organ, zither, strumstick, glasses, bells, chimes, drums, anvil |
| [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) | rubberduck | CC0 | Mechanisms, metal |
| [25 CC0 bang/firework SFX](https://opengameart.org/content/25-cc0-bang-firework-sfx) | rubberduck | CC0 | Gun and explosion transients |
| [Battle at sea](https://opengameart.org/content/battle-at-sea) | Thimras | CC0 | Heavy guns, impacts |
| [Chunky explosion](https://opengameart.org/content/chunky-explosion) | Joth | CC0 | Explosions |
| [Muffled distant explosion](https://opengameart.org/content/muffled-distant-explosion) | NenadSimic | CC0 | Explosions |
| [Electricity game sound pack](https://opengameart.org/content/electricity-game-sound-pack) | faxcorp | CC0 | Lasers, ion guns, shields |
| [Metal impact sounds](https://opengameart.org/content/metal-impact-sounds) | BMacZero | CC0 | Hull hits, debris |
| [Mechanical sounds](https://opengameart.org/content/mechanical-sounds) | BMacZero | CC0 | Launchers, cockpit |
| [Rocket engine](https://opengameart.org/content/rocket-engine) | theMinesAreShakin | CC0 | Engine burn, afterburner, missile motors |
| [Underwater or space engine rumble](https://opengameart.org/content/underwater-or-space-engine-rumble) | gmason | CC0 | Engine rumble |
| [Generator loop](https://opengameart.org/content/generator-loop) | YCbCr | CC0 | Engine and station hum |
| [Helicopter sounds](https://opengameart.org/content/helicopter-sounds) | aquinn | CC0 | Turbines |
| [Engine sounds](https://opengameart.org/content/engine-sounds2) | pauliuw | CC0 | Engine middles |
| [Engine/mechanic working sound](https://opengameart.org/content/enginemechanic-working-sound) | jwiese | CC0 (or CC BY 3.0) | Kharad engines, mining sites |
| [Overloading sound](https://opengameart.org/content/overloading-sound) | jwiese | CC0 (or CC BY 3.0) | Charging |
| [Steamboat engine](https://opengameart.org/content/steamboat-engine-sound) | Spring Spring | CC0 | Kharad engines |
| [Defect motor loop](https://opengameart.org/content/defect-motor-loop) | qubodup | CC0 | Damaged and Kharad engines |
| [Electronic device loop](https://opengameart.org/content/electronic-device-loop) | qubodup | CC0 | Cockpits |
| [Machine shutting down](https://opengameart.org/content/machine-shutting-down) | Cough-E | CC0 | Failures |

## The ship's voice

Spoken warnings come from [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), a text to speech model by hexgrad
under Apache 2.0, run locally through [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) (MIT). `cast.json` says
which voice, or blend of two, each side's ships have. People in the game are not voiced.

## Music

Written for this game. Tunes, harmony, orchestration and drums are in `data/music`, and played live.

## Building

```bash
python3 -m venv .venv && .venv/bin/pip install numpy scipy soundfile numba kokoro-onnx
.venv/bin/python fetch.py
for part in effects engines instruments voices; do .venv/bin/python $part.py; done
```

`fetch.py` needs `git`, `unzip` and `7z`; the rest needs `ffmpeg`. Name sounds after a script to build only those,
for example `effects.py laser plasma`, while trying things out; a full run also writes the index in `data/`.
After changing a warning in `data/radio/cockpit.json`, run `voices.py`: it renders only what is new, and the tests fail until it has.
