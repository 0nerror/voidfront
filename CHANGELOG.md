# Changelog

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
