# Voidfront: development guide

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Strict typecheck, then production build to `dist/` |
| `npm test` | Unit tests (Vitest) |
| `npm run smoke` | Plays the built game in a browser: menus, keys, mouse, gamepad, touch, rebinding, both views |
| `npm run smoke:lab` | Drives every control of the graphics lab |
| `npm run capture:flight -- --at chase@4,cockpit@18` | Stills of the game, flown by the autopilot (`view@seconds`) |
| `npm run capture -- --shots skirmish --time 2` | Deterministic lab stills into `captures/` for art review |
| `node scripts/leakcheck.mjs` | Disposes each engine and confirms the GPU holds no geometry or textures |

Everything below `npm test` runs against `dist/`, so build first, and needs a `playwright` package that
Node can resolve; it is not a project dependency. Open `?lab` to go straight to the graphics lab.

## Status

Phases 1 (rendering) and 2 (flight) are done. There is no combat, mission framework, economy, campaign,
or audio yet. In the lab, `DemoFlight` (scripted path) and `Skirmish` (staged gunfire) are art-review
tools with no gameplay logic; the game itself uses neither.

## Architecture

```
data/*.json --Zod--> registries
                         |
React UI <-> Zustand <-> FlightGame (or GraphicsLab) --owns--> GameLoop (fixed 60 Hz, interpolated render)
                         |-- InputManager or Autopilot --> FlightControls
                         |-- FlightSim: FlightModel, CollisionWorld, NavCourse, RockField   (no renderer)
                         `-- SpaceStage: RenderPipeline, CameraRig, Backdrop, effects       (no rules)
```

| Folder | Responsibility |
| --- | --- |
| `data/` | All content, as JSON. A new file in a folder registers itself. |
| `src/data/` | Zod schemas and registries |
| `src/game/core/` | Loop, math, seeded random, disposal |
| `src/game/rendering/` | Pipeline, passes, materials, shadows, camera |
| `src/game/shaders/` | GLSL. `chunk_*.glsl` files are includable as `#include <vf_*>` |
| `src/game/physics/` | Flight model, triangle tree, collision queries |
| `src/game/flight/` | The flyable game: simulation, course, autopilot, HUD data, composition root |
| `src/game/input/` | Keyboard, mouse, gamepad and touch to `FlightControls` |
| `src/game/world/` | `SpaceStage` (shared by game and lab), asteroid placement, sector building |
| `src/game/models/` | Modelling kit, procedural ships, GLB importer |
| `src/game/environment/`, `effects/`, `entities/` | Scene content |
| `src/game/lab/` | The graphics test scene |
| `src/stores/`, `src/ui/` | Zustand and React. The engine never imports either. |

Folders for later systems (combat, AI, missions, campaign, persistence, audio) are
created when their code is, so the tree never advertises things that do not exist.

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
heavier equipment in Phase 5 will slow a ship down with no special cases. The one stylised part is grip:
manoeuvring thrust works off sideways momentum and hands 55% of it back as forward speed. It never adds
energy, and engines stop pushing at the speed limit even in a slide, so weaving is not faster.

**`FlightSim` has no renderer.** Tests fly the whole course with the autopilot using only the controls a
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
unreadable. Campaign saves are a separate system on IndexedDB in Phase 5.

**The lean into a yaw is visual only.** The simulation never sees it.

## Adding content

- **Livery, lighting rig, lab shot, environment:** add JSON under `data/`. No code.
- **Handling:** `flight` in ship JSON. Tonnes, kilonewtons, metres, seconds; axis triples are pitch, yaw, roll.
- **Sector:** add JSON to `data/sectors`: spawn, placed ships, belts, nav course. A gate can be anchored to
  a ship, in that ship's own coordinates.
- **Default controls:** `data/input/default-bindings.json`.
- **Procedural ship:** write a builder returning `ShipModel`, list it in `ModelLibrary`, add ship JSON.
  A cockpit interior is optional and listed the same way.
- **GLB ship:** set `"model": { "kind": "glb", "url": "...", "scale": 1 }`. Contract:
  - Axes: -Z forward, +Y up, metres.
  - Materials named `<slot>` or `<slot>_<pattern>`. Slots: `primary secondary accent trim metal glass
    glow marking`. Patterns: `panels windows hazard louvers veins rock`. Textures are ignored.
  - Empties: `hp_gun_<id>` (also `missile`, `turret`, `torpedo`) aimed down local -Z, `engine_<n>`
    with scale.x as nozzle size, and `cockpit` at the pilot's eye.

## Known limits

- Frame rate has only been observed under software rendering, which says nothing about real
  hardware. Profile on a mid-range GPU before Phase 3 adds load.
- Pointer capture, gamepads and touch were tested with simulated events, not real devices.
- Placed ships are stationary; collision supports moving bodies but nothing drives them yet.
- Shadows cover fighters near the camera focus and one capital ship. Fleet battles need a policy.
- Fighters do not cast shadows on capital ships.
- The production bundle is one chunk; split it once the menu exists.
