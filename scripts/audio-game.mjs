/**
 * Listen to the real game: fly missions from launch to debrief at true speed with a computer at the
 * stick, record every bus, and check what the player would have heard. Nothing is drawn, because
 * this has to keep time on machines without a graphics card. `--wav DIR` keeps the recordings.
 */
import { mkdirSync } from 'node:fs';
import { arg, openGame } from './lib.mjs';
import { analyse, db, recorder, save } from './tape.mjs';

const keep = arg('wav', null);
if (keep) mkdirSync(keep, { recursive: true });
const SECONDS = Number(arg('seconds', 40));
const BUSES = ['master', 'music', 'engines', 'weapons', 'explosions', 'environment', 'comms', 'interface'];
const results = [];
const check = (ok, what) => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
/** Middle value of the steps that are not silence. */
const typical = (r) => db([...r.steps].sort((a, b) => a - b)[Math.floor(r.steps.length / 2)]);

async function sortie(mission, view, closeTo) {
  const { page, problems, close } = await openGame({ width: 480, height: 270, query: 'capture&nebula=128', init: recorder });
  await page.waitForFunction(() => window.__voidfront, null, { timeout: 60000 });
  await page.evaluate(() => (window.__voidfront.audio.unlock(), window.__voidfront.loop.start()));
  await page.evaluate(async ([id, view]) => {
    const g = window.__voidfront;
    g.stage.pipeline.render = () => {};
    window.__lines = [];
    const { onLine } = g.audio.comms;
    g.audio.comms.onLine = (line) => (line && window.__lines.push({ at: g.sim.time, ...line }), onLine(line));
    await g.launch(window.__kit.mission(id));
    g.apply({ ...g.settings, view });
    g.opening = 0;
    g.engagePilot(0.8, 'hard');
  }, [mission, view]);
  // Join the fight a little before it starts, by simulating the way there at once
  await page.evaluate((near) => {
    const g = window.__voidfront;
    const foe = () => g.sim.crafts.some((c) => c.alive && c.team === 'hostile' && c.flight.position.distanceTo(g.sim.player.flight.position) < near);
    g.sim.player.harm = 0.25;
    for (let i = 0; i < 60 * 90 && !foe() && g.phase === 'flying'; i++) g.fixedUpdate(1 / 60);
  }, closeTo);
  await page.evaluate(() => {
    const g = window.__voidfront;
    window.__trace = [];
    window.__cost = [];
    const update = g.audio.update.bind(g.audio);
    g.audio.update = (...a) => {
      const t = performance.now();
      update(...a);
      window.__cost.push(performance.now() - t);
    };
    window.__watch = setInterval(() => {
      const { rig } = g.audio;
      window.__trace.push({ t: g.sim.time, thrust: g.sim.player.flight.thrust, mood: rig.music.mood, fury: g.audio.mood.fury, voices: rig.voices.playing, music: rig.music.voices, loops: rig.traffic.count });
    }, 100);
  });
  const raw = await page.evaluate(([b, s]) => window.__tape(b, s), [BUSES, SECONDS]);
  const trace = await page.evaluate(() => (clearInterval(window.__watch), window.__trace));
  const heard = Object.fromEntries(Object.entries(raw).map(([bus, r]) => [bus, analyse(r)]));
  const label = `${mission} (${view})`;
  console.log(`--- ${label}: ${(trace.at(-1).t - trace[0].t).toFixed(0)} s of game in ${SECONDS} s; most voices ${Math.max(...trace.map((t) => t.voices))}, orchestra ${Math.max(...trace.map((t) => t.music))}; moods ${[...new Set(trace.map((t) => t.mood))].join(' > ')}`);
  for (const [bus, r] of Object.entries(heard)) {
    if (keep) save(`${keep}/${mission}-${bus}.wav`, r.x, r.rate);
    console.log(`     ${bus.padEnd(12)} peak ${r.peak.toFixed(2)}  rms ${db(r.rms).toFixed(1)}  typical ${typical(r).toFixed(1)}  loudest ${db(Math.max(...r.steps)).toFixed(1)} dB`);
  }
  const lines = await page.evaluate(() => window.__lines);
  for (const l of lines) console.log(`     ${l.at.toFixed(0).padStart(4)} s  ${(l.who || l.name).padEnd(12)} ${l.text}`);
  const cost = await page.evaluate(() => ({ mean: window.__cost.reduce((a, b) => a + b, 0) / window.__cost.length, worst: Math.max(...window.__cost) }));
  check(cost.mean < 1.5, `${label}: sound takes ${cost.mean.toFixed(2)} ms of a frame (worst ${cost.worst.toFixed(1)})`);
  const { master, music, engines, weapons, explosions, comms } = heard;
  const quiet = engines.steps.filter((s) => db(s) < -44).length / engines.steps.length;
  check(quiet < 0.02, `${label}: the engine never goes quiet (${(quiet * 100).toFixed(1)}% of the time)`);
  check(typical(engines) > typical(music) - 1, 'and is not under the music');
  check(master.peak <= 0.98, `no clipping (peak ${master.peak.toFixed(2)})`);
  check(db(Math.max(...weapons.steps)) > typical(engines) && explosions.peak > 0.2, 'gunfire and explosions stand out');
  check(comms.peak > 0.15 && lines.length > 0, `messages come in over the radio (${lines.length})`);
  const spoken = lines.map((l) => l.text);
  check(new Set(spoken).size >= spoken.length - 1, 'without repeating themselves');

  await page.evaluate(() => window.__voidfront.pause());
  await page.waitForTimeout(900);
  const paused = analyse((await page.evaluate(() => window.__tape(['weapons'], 0.6))).weapons);
  check(db(paused.rms) < -60, 'pausing silences the fight');
  await page.evaluate(() => {
    const g = window.__voidfront;
    g.resume();
    g.sim.player.harm = 0;
    for (let i = 0; i < 60 * 600 && g.phase === 'flying'; i++) g.fixedUpdate(1 / 60);
  });
  await page.waitForFunction(() => window.__voidfront.phase === 'debrief', null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const end = await page.evaluate(() => ({ phase: window.__voidfront.phase, won: window.__voidfront.sim.mission.won, mood: window.__voidfront.audio.rig.music.mood }));
  check(end.phase === 'debrief' && end.mood === (end.won ? 'victory' : 'defeat'), `the debrief has its own music (${end.mood})`);
  await page.evaluate(() => window.__voidfront.enterHangar('terran', window.__kit.ship('tcn-halberd')));
  // The worst case: a computer too busy to draw a single frame
  await page.evaluate(() => window.__voidfront.loop.stop());
  await page.waitForTimeout(3500);
  const bay = analyse((await page.evaluate(() => window.__tape(['engines'], 0.6))).engines);
  const loops = await page.evaluate(() => window.__voidfront.audio.rig.traffic.count);
  check(db(bay.rms) < -60 && loops === 0, `in the hangar every engine has stopped, even with no frames drawn (${db(bay.rms).toFixed(0)} dB, ${loops} passing)`);
  const { missing, size, voices } = await page.evaluate(() => {
    const g = window.__voidfront;
    const state = { missing: g.audio.bank.missing, size: g.audio.bank.size, voices: 0 };
    g.dispose();
    return state;
  });
  check(missing.length === 0 && voices === 0, `every recording loaded; ${size.toFixed(0)} MB decoded`);
  if (problems.length) check(false, `no errors: ${problems.slice(0, 3).join(' | ')}`);
  await close();
}

const flights = [['t4-corrigan-stands', 'chase', 2600], ['v2-hammer-the-anvil', 'cockpit', 2600], ['s3-thorns', 'chase', 2600]];
await Promise.all(flights.filter(([id]) => !arg('only', null) || id.startsWith(arg('only'))).map((f) => sortie(...f).catch((e) => check(false, `${f[0]}: ${e.message}`))));
console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
