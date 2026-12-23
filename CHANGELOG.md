# Changelog

## 0.3.0: Phase 3, combat

### Added
- Dogfight in the outer belt: three waves of Dominion interceptors, five difficulties, debrief, best times.
- VI-9 Falx interceptor.
- Pulse and heavy lasers with travel time, a gun capacitor, seeking missiles, rockets and flares.
- Target selection, missile lock, lead ring, target health, contact markers, scope, missile warning, hit marks.
- Enemy pilots that form up, take turns attacking, evade, dodge missiles, drop flares, withdraw and use the
  same flight model, energy and ammunition as the player.
- Synthesised, positional sound with a volume control.
- Shield rings, hit sparks, muzzle flashes, damage smoke, missile trails and two-stage ship explosions.
- Weapon controls for mouse, keyboard, gamepad and touch.
- Headless combat and AI tests, `npm run balance`, and a browser playthrough of the dogfight.

### Changed
- The title offers the dogfight and the time trial, each with its own scene behind the menu.
- Boost is no longer on the right mouse button, and the gamepad throttle moved to the right stick, to make
  room for weapons. Saved controls and best times carry over; controls you had changed are kept.
- `FlightSim` became `SectorSim`, which holds any number of ships.

## 0.2.0: Phase 2, flight

### Added
- Six-axis flight model with momentum, drift, corner speed, boost and glide, driven by ship data.
- Mouse, keyboard, gamepad and touch controls: rebinding, sensitivity, pitch inversion, optional
  auto-level and self-centring stick.
- Chase and cockpit cameras, with a modelled Halberd cockpit.
- Solid asteroids and capital ships, with shields, hull damage, destruction and respawn.
- The Halberd run: a timed thirteen-gate course with medals, splits and a saved best time.
- HUD: crosshair, drift marker, gate marker, speed, throttle, boost, shield, hull and clock.
- Title, pause and options screens. The autopilot flies behind the title.
- Sector data format, autopilot, headless simulation tests and a browser playthrough test.

### Changed
- The game opens on the title. The graphics lab moved to its own screen (`?lab`).
- Lab and game share one `SpaceStage`, so art changes always reach both.

## 0.1.0: Phase 1, rendering and visual foundation

### Added
- Fixed-timestep game loop with interpolated rendering.
- Render pipeline: sun shadows, ink-data buffer, screen-space ink, glow, bloom, print grade, FXAA.
- Toon surface material: four-tone ramps, screen tone, specular, counter-light rim, environment
  reflections and six procedural detail patterns.
- Modelling kit with lofts, conforming armour plates and crease-aware normals.
- CF-7 Halberd fighter and VDS Basilarch battleship. GLB import path that yields the same model type.
- The Shattered Gate, ringed gas giant, moon, baked nebula, starfield, sun, asteroid belt, space dust.
- Pooled effects: engine plumes with boost and heat haze, bolts, missiles, explosions, debris.
- Camera rig with chase and orbit shots, boost response, glance and shake.
- Graphics lab with seven scenes, four lighting rigs, four liveries and live style controls.
- Zod-validated content: factions, ships, environment, lighting, lab shots.
- Unit tests, browser smoke test, leak check and deterministic capture script.
