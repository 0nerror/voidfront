# Voidfront: The Shattered Gate, design notes

The master brief is the source of truth. This file records what it left open and how we settled it.

## Pillars

1. **Flying is fun on its own.** If an empty sector is dull to cross, combat will not save it.
2. **You are one pilot in something larger.** Battles carry on without you.
3. **Your squadron are people.** Losing one costs you more than a stat bonus.
4. **Every side has a case.** No faction is the villain of its own campaign, or of anyone else's.

## Visual language

The game is a printed comic that moves. These rules apply to everything on screen:

- **Four tones, hard edges.** Deep, mid, lit, highlight. Screen-tone dots live only in the transition.
- **Shadows are colours.** Each faction has its own shadow tint. Pure black is reserved for ink.
- **Two lights.** A warm or neutral key and a saturated counter-light from behind.
- **Line weight means importance.** Heaviest on capital ships, fine inside forms, thinnest far away.
- **Quiet behind, loud in front.** Nebula contrast peaks around the Gate and drops elsewhere.
- **Detail has rest areas.** Machinery sits in recessed bands; armour stays clean.
- **Only emitters glow.** Lit paint never blooms, so glow always means energy.

| Faction | Silhouette | Read in one glance |
| --- | --- | --- |
| Commonwealth | Angular, modular, visible engineering | White and blue, black intakes, hazard marks |
| Dominion | Broad, layered carapace, crowned | Black and crimson, gold ribs, heat glow |
| Sylari | Unbroken organic curves | Silver and emerald, light running in veins |
| Kharad | Asymmetric, patched, exposed | Rust and orange, no two sides alike |

Sylari and Kharad exist as liveries today; their own hull designs are Phase 7 work.

## Ships so far

**CF-7 Halberd** (Commonwealth multirole, 15.6 m). Long axe-head prow, narrow waist, oversized engines
on open trusses, drooped wings ending in forward cannon booms. Four guns, four missile pylons.

**VDS Basilarch** (Dominion battleship, 720 m). Two armoured mandibles around a spinal siege lance,
beetle-backed shoulders, a stepped throne-keep with a crown of vanes, eight turret batteries.

## The mystery (spoilers)

A working answer, so that early missions can plant honest evidence.

- The Gate is one valve in a network. Aetherium is not fuel it uses; it is what the network *sheds*
  when a gate is damaged. The deposits are a wound's scar tissue.
- The builders were not destroyed. They closed the network behind them to contain something, and the
  break in this gate was made from the far side.
- The signals that led four civilizations here within a decade came from the Gate. It needs refined
  Aetherium in quantity to heal, and a war over the stuff is the fastest way to get it refined.
- Open question for Phase 6: whether a healed Gate is a rescue or a breach. Endings turn on it.

Each campaign holds one piece it understands and one it misreads:

| Campaign | Holds | Misreads |
| --- | --- | --- |
| Commonwealth | Survey data showing the break pattern | Dominion defences as invasion plans |
| Dominion | Imperial records of an earlier closing | Containment as a weapon |
| Sylari | Living systems that respond to the Gate | Its hunger as an ecosystem |
| Kharad | Oral history of the last time | Their own ancestors' role in it |

The Gate model already shows it: wreckage is thrown outward from the lower left.

## Flight, as built

- **The nose leads, velocity follows.** The green marker shows where the ship is really going. Good flying
  is keeping it near the crosshair, or knowing when not to.
- **Corner speed.** Ships turn hardest at about 40% throttle. Slowing down for a turn is a real choice.
- **Boost** more than doubles speed and nearly halves turn rate. The tank lasts 4.5 seconds and needs a
  breath before it refills.
- **Glide** cuts the engines and frees the nose. The ship keeps its course while it looks elsewhere, which
  is what strafing a capital ship will be built on.
- **Rocks and hulls are solid.** Brushes are free, hits cost shield then hull, a ram kills. A lost ship
  comes back at the last gate with the clock still running.
- **The Halberd run:** thirteen gates, through the belt, along the Basilarch and home. Gold 0:43, silver
  0:54, bronze 1:15. The autopilot manages 0:37 to 0:46. The times are a first guess and need human runs.

## Combat, as built

- **Range shapes the fight.** Past 900 m, manoeuvre for a lock. At 200 to 600 m, guns. Closer, someone overshoots.
- **Guns** cross 500 m in about 0.7 s, so aim at the lead ring, not the ship. It turns red when the mounts can
  reach it. Holding the trigger empties the capacitor in about six seconds; short bursts keep it alive.
- **Seekers** (6) need 1.3 s of lock in a 16 degree cone. **Rockets** (14) need none, hit hull hard, and are for
  close range. **Flares** (6) pull a missile away about seven times in ten.
- **Rock is a weapon.** It stops bolts, breaks locks and catches missiles.
- **VI-9 Falx**, Dominion interceptor: sickle wings, lances under the chin. Faster and quicker to roll than the
  Halberd, with little shield. Dominion pilots arrive in formation, share a target and attack by turns.
- **The ambush:** three waves of one, two and three. Clearing a wave rearms the ship, restores shields and
  patches 40% of the hull.

Difficulty changes the pilots, never their ships. Wins in 16 fights by a competent computer pilot: Easy 16,
Normal 14, Hard 7, Veteran 3, Elite 1. Human results are still needed.

## Next: Phase 4, mission framework

- Missions as data: objectives, optional objectives, triggers, success and failure, rewards.
- Friendly ships and wingmen with orders, so escort, defence and rescue are possible.
- Briefing and debrief screens around the fight that exists.
- Done when two different mission types can be written without touching code.
