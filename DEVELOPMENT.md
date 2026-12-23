# Voidfront: development guide

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Strict typecheck, then production build to `dist/` |
| `npm test` | Unit tests (Vitest) |
| `npm run balance` | Win rates of three grades of computer pilot against every difficulty |
| `npm run smoke` | Plays the built game in a browser, three runs side by side: the course, the dogfight, and a career from first briefing to ending |
| `npm run smoke:lab` | Drives every control of the graphics lab |
| `npm run screens` | Pictures of every menu and career screen (`--size 390x844 --touch --only hangar,yard`) |
| `npm run capture:flight` | Stills of the game flown by the computer (`--mission t4-corrigan-stands --at chase@4,cockpit@18`) |
| `npm run capture` | Deterministic lab stills for art review (`--shots skirmish --time 2`) |
| `npm run leaks` | Flies missions, opens the hangar, disposes everything, and confirms the GPU holds nothing |
| `npm run audio` | Plays the sound room through the real mixer in a browser, records it and measures it (75 s) |
| `npm run audio:game` | Flies three missions at true speed, records every bus, and checks what a player would hear (90 s) |
| `npm run cost` | Draw calls, triangles and simulation time in the largest battles |

Everything below `npm test` runs against `dist/`, so build first, and needs a `playwright` package that
Node can resolve; it is not a project dependency. Open `?lab` to go straight to the graphics lab.

## Status

All eight phases of the roadmap are built. In the lab, `DemoFlight` and `Skirmish` are staged art-review
tools with no gameplay logic; the game uses neither.

## Architecture

```
data/*.json --Zod--> registries
                         |
React UI <-> Zustand <-> FlightGame (or GraphicsLab) --owns--> GameLoop (fixed 60 Hz, interpolated render)
                         |-- InputManager, FighterBrain or Autopilot --> PilotControls
                         |-- SectorScene, one per sector
                         |     |-- SectorSim: Craft, Ordnance, Encounter, NavCourse, CollisionWorld  (no renderer)
                         |     `-- visuals that read the sim: CraftVisual, OrdnanceVisuals, AsteroidField
                         |-- SimEvents --> CombatFeedback, AudioManager, HudWriter, notices
                         `-- SpaceStage: RenderPipeline, CameraRig, Backdrop, effects                (no rules)
```

| Folder | Responsibility |
| --- | --- |
| `data/` | All content, as JSON. A new file in a folder registers itself. |
| `src/data/` | Zod schemas (`schemas` for flight and combat, `story`, `economy`), registries, and `validate`, which checks files against each other |
| `src/game/core/` | Loop, math, seeded random, disposal |
| `src/game/rendering/` | Pipeline, passes, materials, shadows, camera |
| `src/game/shaders/` | GLSL. `chunk_*.glsl` files are includable as `#include <vf_*>` |
| `src/game/physics/` | Flight model, triangle tree, collision queries |
| `src/game/sector/` | One sector: `SectorSim` (rules) and `SectorScene` (what it looks like) |
| `src/game/combat/` | Craft and their systems, weapons, turrets, bolts, missiles, targeting, waves, events |
| `src/game/mission/` | Units, triggers, objectives, orders, radio, carrier decks |
| `src/game/career/` | Pure functions over a `Career`: rewards, market, fitting, decisions, sorties |
| `src/game/hangar/` | The room the ship stands in |
| `src/persistence/` | IndexedDB, saves, migrations |
| `src/game/ai/` | Steering, fighter pilots, squadrons, captains of large ships, and a pilot for whole missions |
| `src/game/audio/` | Mixer, controllers and score; see [Audio](#audio) |
| `public/audio/`, `tools/audio/` | Recordings, and the scripts that build them |
| `src/game/flight/` | Composition root, course, autopilot, HUD data |
| `src/game/input/` | Keyboard, mouse, gamepad and touch to `PilotControls` |
| `src/game/world/` | `SpaceStage` (shared by game and lab), asteroid placement, sector building |
| `src/game/models/` | Modelling kit, procedural ships, GLB importer |
| `src/game/environment/`, `effects/`, `entities/` | Scene content |
| `src/game/lab/` | The graphics test scene |
| `src/stores/`, `src/ui/` | Zustand and React. The engine never imports either. |

Rules flow one way: `career` makes a `Sortie`, the sortie makes a `SectorSim`, the sim returns a
`MissionResult`, and `career` turns that into the next `Career`. Nothing in flight knows what money is.

### Frame graph

1. **Sun shadows.** Two depth maps: fighters near the focus, and the capital ship.
2. **Backdrop**, then a depth clear, then **world**, into two targets: HDR colour and *ink data*
   (view normal, linear depth, packed object / part / ink class).
3. **Ink.** Draws outlines and copies depth forward.
4. **Glow.** Plumes, bolts and flashes, depth-tested. After ink, so light spills over linework.
5. **Bloom**, **grade** (heat haze, tone curve, speed lines, paper), **FXAA**.

## Decisions

**Screen-space ink, not inverted hulls.** Inverted hulls need smooth normals and break on
hard-edged plates, which is what these ships are made of. Working from an ID and depth buffer gives
constant line width, per-class weights (capital ships are inked heavier) and works on any GLB.
Depth is compared as 1/z, which is linear across a plane in screen space, so a hull seen edge-on does
not fill with false lines. Contours sit outside the form; creases are thinner and fade with distance.

**One surface material.** `ToonMaterial` covers ships, rocks, the Gate and debris. Vertices carry a
*surface code* (paint slot + detail pattern); factions supply a colour per slot; `palette.ts` derives
four tones. A ship is one draw call, and any ship can wear any livery.

**Shadows take the faction's tint, never grey.** A test enforces it.

**Patterns come from object-space position, not UVs.** Panel seams, louvres, windows, veins and rock
work on any mesh and fade out before they can shimmer.

**Fireballs are solid.** Smoke and fire puffs are opaque, depth-writing impostors, so they enter the
ink buffer and get drawn outlines like everything else. They die by being eaten away, not by fading.

**The nebula is baked** to a cubemap at load, one face per tick. Per frame it costs one texture fetch,
and its mips supply blurred reflections for glass and metal.

**Distance has its own scene.** Planets and the Gate live in `backdrop` with a parallax factor of
0.004, so a planet and a cockpit never fight over depth precision.

**Effect blending contract.** Glow materials output added light in RGB and heat distortion in alpha.
Use `createEffectMaterial`; anything that writes other alpha values will bend the image.

**No MSAA.** It would blur IDs and depth in the ink buffer. FXAA runs last; the lab's Supersample
option renders at 1.5x for a cleaner line.

**Adaptive resolution** lowers render scale when frames run long. Disabled in capture mode.

### Flight

**Forces, not curves.** Handling is thrust and torque divided by mass and inertia, all from ship JSON, so
heavier equipment slows a ship down with no special cases. The one stylised part is grip:
manoeuvring thrust works off sideways momentum and hands 55% of it back as forward speed. It never adds
energy, and engines stop pushing at the speed limit even in a slide, so weaving is not faster.

**`SectorSim` has no renderer.** Tests fly the whole course with the autopilot using only the controls a
player has. If a sector edit makes the course impossible, a test fails.

**Exact collision for things you fly around, spheres for things that move.** Ships and rocks are triangle
trees built from the drawn mesh, so a gap that looks open is open. The player is six spheres, walked along
each step in hops shorter than the smallest sphere, so nothing is skipped at boost speed. A step costs
about 0.01 ms.

**Rocks belong to the simulation.** `RockField` places and tumbles them; `AsteroidField` only draws them.
Belts keep clear of the course line automatically.

**The mouse is a stick, not a look control.** Deflection sets turn rate. Where the browser refuses to
capture the pointer (embedded pages do), the cursor's offset from centre is the stick instead.

**The HUD bypasses React.** React mounts it once; a painter writes to the elements each frame from
`HudFrame`. Everything slower than a frame (phase, notices, options) goes through Zustand.

**Preferences and best times live in localStorage**, validated on load and replaced by defaults if
unreadable. Careers are saved separately, in IndexedDB.

**The lean into a yaw is visual only.** The simulation never sees it.

### Combat

**One `Craft`, one set of controls.** Player and enemy ships are the same class, step the same flight model
and spend the same energy and ammunition. AI writes `PilotControls`, exactly what the input manager writes.
Difficulty changes reaction, aim, nerve, how many attack at once and how often missiles fly. It never
touches an enemy's hull, shields or engines. One number, `harm`, sets the share of enemy fire the player's own
ship takes, because missions pit a pilot against more ships than any aim setting could make fair. Collisions
always hurt in full. Friendly ships fly at Normal skill whatever the difficulty, so raising it does not raise them.

**The simulation reports, others react.** `SectorSim` emits `SimEvent`s. Effects, sound, HUD counters and
notices each listen; none of them can change an outcome.

**What you see is what can hit you.** `OrdnanceVisuals` draws the simulated bolts and missiles. Bolts are
swept against ships in the ship's moving frame, so nothing slips between steps, and are ray-cast against
rock once, when fired. Rocks barely move, so one cast is enough.

**Guns swing a little.** Mounts turn up to `gimbalDeg` to meet the lead point. It rewards getting the nose
close, without making a mouse do sub-degree tracking.

**Missiles are beatable by design.** They out-run a ship but cannot out-turn one: put them on the beam, break
late, drop flares, or put a rock in the way. A seeker will not leave the rail without a lock, so a held
trigger fires at the moment of locking and never wastes one.

**Squadrons take turns.** `Squadron` lets a limited number attack while the rest hold at stand-off range.
Doctrine (`data/ai`) says how a faction fights; `FighterBrain` runs it as a small state machine: form,
attack, hold, extend, evade, dodge, withdraw.

**Pilots aim ahead of the lead.** Steering is proportional, so it trails a moving target by about 0.28 s.
Pilots correct for that, better ones more fully. Without it they circle forever with no shot.

**Balance is measured.** `npm run balance` flies hundreds of headless fights in seconds. Tests hold the order
Easy > Hard > Elite. Computer pilots are not people, so treat the numbers as relative.

**Far ships burn brighter.** Engine flames and bolts are drawn larger with distance, or anything past 400 m
would be a few dark pixels.

**Preferences are versioned.** Version 2 made room for weapons. Migration keeps any control the player chose
and moves only untouched defaults.

### Missions and careers

**A mission is data.** Units, objectives, triggers, orders and radio lines are JSON; `Mission` interprets them.
None of the 24 missions has code of its own.

**Every mission is proven winnable.** `MissionPilot` flies the player's ship with the player's controls, and a test
for each campaign has it win every mission on Normal in the ship a new pilot would have. It does not buy
upgrades or give orders, so it is a floor, not an estimate of a person.

**Content is checked twice.** Zod checks each file; `validateContent` checks that every id exists, every flag that
is asked for can be earned, and every ending can be reached. Both run in the tests.

**Large ships are taken apart.** Shields, engines, command, weapons and hangar are places on the hull with their
own health. Losing one costs the ship what it did. A friendly ship with a working hangar rearms the player.

**Careers are values.** `career/` never mutates: each function takes a career and returns the next. Saving is
writing the value down, and any state can be built in a test without playing to it.

**What was learned outlives the pilot.** Evidence about the Gate and endings seen are kept in a profile beside the
saves, which is what makes the sixth ending reachable by playing more than one side.

**Saves carry a version** and are brought forward one step at a time. Ids that no longer exist are dropped and
replaced with stock parts. A question left open when the page was closed is asked again in the ready room.

**The bundle is four chunks** (three, libraries, content, game), so an update to the game does not
make a returning player download the libraries again.

**The mouse is taken at the click that launches**, not when the mission is ready: browsers grant capture only within about five
seconds of a click, and loading can take longer. `InputManager.reserve` holds it through loading. Refused, the cursor steers
instead, and the HUD says when it has left the view. `scripts/smoke-steering.mjs` covers every way control has been lost.

## Audio

Version 1.1 replaced the whole sound system. The old one could not be mixed louder into something good: each sound
was one oscillator and a burst of noise, the engine was a single low sawtooth some 30 dB down and below what a laptop
speaker can play, everything shared one limiter, and each score was eight bars that never changed.

```
SimEvents, state --> AudioManager
  |-- EngineAudio       own engine: rumble, drive, whine, burn, extras. Never attenuated by distance
  |-- WeaponAudio       guns, launchers, missile motors, near misses
  |-- DamageAudio       shields, hull, how each class of ship dies
  |-- CockpitAudio      tones and warnings, most urgent first
  |-- EnvironmentAudio  the cockpit, and the place outside it
  |-- Traffic           the loudest four engines of other ships, with doppler
  |-- Comms             the radio: messages, static and clicks
  |-- ShipVoice         spoken warnings from the ship's computer
  `-- MusicDirector     compose --> Sampler
        all through CuePlayer / LoopVoice --> Mixer (seven buses) --> glue, limiter, ceiling
```

**Recordings, not oscillators.** 77 effects, most in several takes, 38 loops and 52 instruments were built offline by
`tools/audio` from public domain recordings layered with synthesis, balanced to a target spectrum for their weight.
Synthesis appears where nothing could be recorded. Sources and licences: [tools/audio/SOURCES.md](tools/audio/SOURCES.md).

**Engines are four layers** that move separately with revolutions, load and boost, so a throttle change is heard as
work and not as a volume knob. Rumble never stops while the ship lives. A maker chooses the loops, a class changes
their pitch, weight and lag, and a fitted drive adds to that. Under 45% hull the engine misfires; the rumble carries on, so
it never seems to have been switched off.

**The mixer** gives each category a bus with its own volume. The ship's voice pushes music and engines down while it
speaks, and large explosions push everything down for a moment. In the cockpit the canopy dulls guns and explosions and the
engine is heard through the frame. A limiter and a soft ceiling at 0.97 follow; in play they are rarely reached.

**Voices are pooled.** Each bus has a limit. When it is full, the least important sound that has played its attack
gives way. A cue never repeats the same take twice running and has a least spacing, so rapid fire stays crisp.

**The score is played live** on sampled instruments. A theme (one for each side, and one for the Gate) has tunes,
harmony, orchestra and drums; the score says which parts play in each of eleven moods, in several eight-bar sections. No
section follows itself, tunes return varied, and in a fight the enemy's tune can break in. Mood comes from a pure function of the
battle that rises at once and falls slowly. Changes land on a beat.

**Talk cannot change a battle.** `Dialogue` picks remarks with its own random numbers and never lets the
story be talked over. `Chatter`, for the enemy, is not in the simulation at all.

**Only the ship speaks.** Version 1.1 voiced every line with a speech model. It was clear but had no feeling, which people
need and a computer does not. Do not voice characters again without recordings of actors: `Comms` shows each message for
as long as it takes to read, and `ShipVoice` plays the warnings.

**Everything degrades to silence.** Files load on demand; a missing one is reported once. Sound starts at the first
click or key press, as browsers require. Loops free their source after half a second of silence.

**The sound room** (title screen, or `?sound`) plays every category on demand through the same controllers and mixer, with
every volume and a meter for each bus. `npm run audio` works the same bench.

## Adding content

- **Livery, lighting rig, lab shot, environment:** add JSON under `data/`. No code.
- **Handling:** `flight` in ship JSON. Tonnes, kilonewtons, metres, seconds; axis triples are pitch, yaw, roll.
- **Sector:** add JSON to `data/sectors`: spawn, placed ships, belts, nav course. A gate can be anchored to
  a ship, in that ship's own coordinates.
  Add an `encounter` for waves of enemies. To offer it as instant action, list it in `src/ui/flight/Title.tsx`.
- **Mission:** JSON in `data/missions/<faction>`, then add its id to the campaign. Copy one of the same type.
  Run `npx vitest run tests/content.test.ts` and the campaign's test.
- **Module, character, lore, ending:** JSON in the folder of that name.
- **Weapon:** add JSON to `data/weapons`, then mount it in a ship's `weapons` by hardpoint id.
- **Difficulty or doctrine:** JSON in `data/difficulty`, `data/ai`. Run `npm run balance` after.
- **Sound effect:** a function in `tools/audio/effects.py`, then a line in `data/audio/cues.json` for how it is mixed.
  Weapons name theirs in `sound`, `blast` and `motor`.
- **Engine:** loops in `tools/audio/engines.py`, combined in `data/audio/engines.json`.
- **Dialogue:** write it in the mission or character. It is not voiced.
- **Ship warnings:** change `data/radio/cockpit.json`, then run `tools/audio/voices.py`. The tests fail until each has a
  recording.
- **Music:** tunes and orchestras in `data/music/themes.json`, what is played when in `score.json`.
- **Default controls:** `data/input/default-bindings.json`.
- **Procedural ship:** write a builder returning `ShipModel`, list it in `ModelLibrary`, add ship JSON.
  A cockpit interior is optional and listed the same way.
- **GLB ship:** set `"model": { "kind": "glb", "url": "...", "scale": 1 }`. Contract:
  - Axes: -Z forward, +Y up, metres.
  - Materials named `<slot>` or `<slot>_<pattern>`. Slots: `primary secondary accent trim metal glass
    glow marking`. Patterns: `panels windows hazard louvers veins rock`. Textures are ignored.
  - Empties: `hp_gun_<id>` (also `missile`, `turret`, `torpedo`) aimed down local -Z, `engine_<n>`
    with scale.x as nozzle size, and `cockpit` at the pilot's eye.

## The public page

<https://0nerror.github.io/voidfront/> is GitHub Pages serving the `gh-pages` branch, which holds only the built game.
Pushing to `main` does not change it: run `npm run deploy` once the work is committed. `public/preview.jpg` is the picture
on the home page and in shared links. After adding a library or font, add its licence to `THIRD-PARTY.txt`.

## Known limits

- Frame rate has only been observed under software rendering, which says nothing about real hardware.
  The largest battles draw about 60 calls and 350,000 triangles, and a simulation step takes about 0.05 ms.
- Pointer capture, gamepads and touch were tested with simulated events, not real devices.
- Difficulty was tuned against a computer pilot. On Hard, "Hammer the Anvil", "The Praetor's Door" and "The
  Listening" beat it almost every time in a stock ship; people who upgrade and give orders should do better.
- Shadows cover fighters near the camera focus and one capital ship.
- Fighters do not cast shadows on capital ships.
- The mix was balanced by measurement: levels, spectra and recordings of real missions. The author could not listen to
  it, so taste is untested. `data/audio/mix.json` and `cues.json` hold every level.
- Decoded audio takes about 230 MB on a computer during a mission, and roughly a third less on phones.
- Enemy pilots avoid rocks by bounding sphere, so they give long rocks more room than they need.
- All sectors loaded together must share one environment.
