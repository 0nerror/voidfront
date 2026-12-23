# Changelog

## Unreleased

### Added
- A public page at <https://0nerror.github.io/voidfront/>, and a license.

## 1.2.0: Voices

### Changed
- People are read again, not heard. The synthetic voices of pilots, commanders, enemies and briefings had no feeling
  in them. The radio clicks open and shut round a little static instead.
- The ship's computer keeps its voice, and now speaks at once instead of waiting for the radio to clear.
- Messages stay up for as long as they take to read.
- The download is 9 MB smaller, and missions load sooner.

### Fixed
- On a slow computer the engine could carry on into the hangar, or through a loading screen.

## 1.1.1: Keeping hold of the controls

### Fixed
- Steering could stop working in the middle of a mission. Since 1.1.0 a mission could take longer to load than a browser
  remembers a click, so it refused to hand over the mouse, and steering died when the cursor left the game. The mouse
  is now taken at the click, and a later click or key press takes it back if it is lost.
- A cursor that leaves the view while steering now says so.
- A fault in the sound, or one bad frame, no longer stops the game.
- On touch screens, a finger the browser lost track of no longer blocks steering.
- A crashed graphics driver is explained instead of leaving a frozen picture.

## 1.1.0: Sound

### Added
- Engines in four layers that answer throttle, load, boost, damage and fitted drives, different for every maker and
  class of ship. Other ships are heard going past.
- Weapons, launches, missile motors, shield and hull hits built from recordings, in several takes each.
- An ending for each size of ship, from a fighter's crack to a battleship's twelve seconds.
- Orchestral scores for each side, played live, in eleven moods that follow the battle.
- A voice for every line: briefings, orders, wingmen, debriefs, the ship itself and intercepted enemies.
- Wingmen call out contacts, missiles, fallen shields and ships in trouble; commanders remark on objectives.
- Cockpit tones, spoken warnings, and a sound for each kind of place.
- A sound room to hear and mix all of it. Eight volumes in the options.

### Changed
- Subtitles last as long as the voice.
- Settings for the two old volumes carry over to the eight new ones.
- The download is about 27 MB larger. Sound loads as it is needed, after the game has started.

### Removed
- The synthesiser and its recipes.

## 1.0.0: Phases 4 to 8

### Added
- Mission framework: units, objectives, triggers, orders and radio, all as data. Twelve mission types.
- Four campaigns of six missions, with choices that change what follows, and six endings.
- Squadrons of named pilots with orders, voices, injuries and, on the harder settings, funerals.
- Twenty-four ships to fly from four makers, and warships with shields, engines, command, weapons and hangars that
  can be shot out one at a time.
- Plasma, scrap, thorn, ion and particle guns, hornets, torpedoes, disruptor missiles and turrets.
- Ready room: mission board, briefing with a map, hangar, ship yard, equipment, squadron, database and archive.
- Economy, ranks, reputation, medals and modules with trade-offs.
- Automatic and manual saves in IndexedDB, versioned, with everything learned about the Gate kept between careers.
- Carriers rearm fighters that keep close.
- A score for each side that builds with the fight.
- Phone layouts, and touch orders.
- Tests that fly every mission, check all content against itself, and play a career in a browser.

### Changed
- Lower difficulties also soften enemy fire on the player's own ship.
- The dogfight and time trial moved under Instant action.
- The download is split into four parts, so updates fetch less.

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
