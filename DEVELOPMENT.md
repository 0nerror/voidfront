# Voidfront: development guide

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Strict typecheck, then production build to `dist/` |
| `npm test` | Unit tests (Vitest) |
| `npm run smoke` | Drives the built app in a browser: live loop, every control, clean console |
| `npm run capture -- --shots skirmish --time 2` | Deterministic stills into `captures/` for art review |
| `node scripts/leakcheck.mjs` | Disposes the lab and confirms the GPU holds no geometry or textures |

The last three run against `dist/`, so build first. They need a `playwright` package that Node
can resolve; it is not a project dependency. `capture` also takes `--size 1600x900`, `--boost`,
`--ui`, `--tag name` and `--settings '{"lighting":"eclipse","livery":"sylari"}'`.

## Status

Phase 1 (rendering and visual foundation) is done. Nothing from Phase 2 onward exists yet: no player
flight, combat, missions, economy, saves or audio. The lab's scripted flight (`DemoFlight`) and
staged gunfire (`Skirmish`) are art-review tools with no gameplay logic, to be replaced, not extended.

## Architecture

```
data/*.json --Zod--> registries
                         |
React UI <-> Zustand <-> GraphicsLab --owns--> GameLoop (fixed 60 Hz sim, interpolated render)
                         |-- DemoFlight, Skirmish, EffectsSystem, AsteroidField   (simulation)
                         |-- ShipVisual, Backdrop, SpaceDust                      (scene content)
                         `-- CameraRig, RenderPipeline                            (presentation)
```

| Folder | Responsibility |
| --- | --- |
| `data/` | All content, as JSON. A new file in a folder registers itself. |
| `src/data/` | Zod schemas and registries |
| `src/game/core/` | Loop, math, seeded random, disposal |
| `src/game/rendering/` | Pipeline, passes, materials, shadows, camera |
| `src/game/shaders/` | GLSL. `chunk_*.glsl` files are includable as `#include <vf_*>` |
| `src/game/models/` | Modelling kit, procedural ships, GLB importer |
| `src/game/environment/`, `effects/`, `entities/` | Scene content |
| `src/game/lab/` | The graphics test scene |
| `src/stores/`, `src/ui/` | Zustand and React. The engine never imports either. |

Folders for later systems (physics, combat, AI, missions, campaign, persistence, audio) are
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

## Adding content

- **Livery, lighting rig, lab shot, environment:** add JSON under `data/`. No code.
- **Procedural ship:** write a builder returning `ShipModel`, list it in `ModelLibrary`, add ship JSON.
- **GLB ship:** set `"model": { "kind": "glb", "url": "...", "scale": 1 }`. Contract:
  - Axes: -Z forward, +Y up, metres.
  - Materials named `<slot>` or `<slot>_<pattern>`. Slots: `primary secondary accent trim metal glass
    glow marking`. Patterns: `panels windows hazard louvers veins rock`. Textures are ignored.
  - Empties: `hp_gun_<id>` (also `missile`, `turret`, `torpedo`) aimed down local -Z, `engine_<n>`
    with scale.x as nozzle size, and `cockpit` at the pilot's eye.

## Known limits

- Frame rate has only been observed under software rendering, which says nothing about real
  hardware. Profile on a mid-range GPU before Phase 3 adds load.
- Shadows cover fighters near the camera focus and one capital ship. Fleet battles need a policy.
- Fighters do not cast shadows on capital ships.
- The production bundle is one chunk; split it once the menu exists.
