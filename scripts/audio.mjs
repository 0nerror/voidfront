/**
 * Play the sound room through the real mixer, record what comes out, and measure it against what
 * was asked of the audio. Several browsers share the work. `--wav DIR` keeps the recordings.
 */
import { mkdirSync } from 'node:fs';
import { arg, openGame } from './lib.mjs';
import { analyse, db, fft, recorder, save } from './tape.mjs';

const keep = arg('wav', null);
if (keep) mkdirSync(keep, { recursive: true });
const only = arg('only', null);

const results = [];
const check = (ok, what) => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

/** One browser with the sound room open. */
async function room(work) {
  const { page, problems, close } = await openGame({ width: 1200, height: 900, query: 'sound&capture', init: recorder });
  await page.getByRole('button', { name: 'Turn the sound on' }).click();
  await page.waitForFunction(() => window.__bench.audio.rig?.context.state === 'running');
  // Music plays under everything in the game, but these measure one thing at a time
  await page.evaluate(() => {
    const { audio } = window.__bench;
    window.__volumes = { master: 0.85, music: 0.75, engines: 0.85, weapons: 0.85, explosions: 0.9, environment: 0.75, comms: 0.9, interface: 0.75 };
    window.__mix = (change) => audio.setVolumes({ ...window.__volumes, ...change });
    window.__mix({ music: 0, environment: 0 });
  });
  await page.waitForTimeout(400);
  const tape = async (name, act, seconds, buses = ['master'], arg) => {
    const raw = await page.evaluate(([code, buses, seconds, arg]) => {
      const recording = window.__tape(buses, seconds);
      if (code) setTimeout(() => void new Function('b', 'arg', `return (${code})(b, arg)`)(window.__bench, arg), 60);
      return recording;
    }, [act ? String(act) : null, buses, seconds, arg]);
    const out = Object.fromEntries(Object.entries(raw).map(([bus, r]) => [bus, analyse(r)]));
    for (const [bus, r] of Object.entries(out)) {
      if (keep) save(`${keep}/${name}${buses.length > 1 ? `-${bus}` : ''}.wav`, r.x, r.rate);
      console.log(`     ${name.padEnd(26)} ${bus.padEnd(10)} peak ${r.peak.toFixed(2)}  ${db(r.rms).toFixed(1)} dB  low/mid/high ${[r.low, r.mid, r.high].map((v) => Math.round(v * 100)).join('/')}  centre ${Math.round(r.centroid)} Hz`);
    }
    return buses.length > 1 ? out : out[buses[0]];
  };
  await work({ page, tape, wait: (s) => page.waitForTimeout(s * 1000), warm: (kind, ids) => page.evaluate(([k, i]) => window.__bench.audio.bank.warm(k, i), [kind, ids]) });
  const missing = await page.evaluate(() => window.__bench.audio.bank.missing);
  if (missing.length) check(false, `every recording loads (missing ${missing.join(', ')})`);
  if (problems.length) check(false, `no errors: ${problems.join(' | ')}`);
  await close();
}

const loudest = (r) => db(Math.max(...r.steps));
/** Seconds the sound stays within 25 dB of its loudest. */
const lasts = (r) => (r.steps.filter((s) => db(s) > loudest(r) - 25).length * 0.05);

const jobs = {
  async engine({ page, tape, wait }) {
    await page.evaluate(() => window.__bench.throttle('idle'));
    await wait(2);
    const idle = await tape('engine-idle', null, 2);
    await page.evaluate(() => window.__bench.throttle('low'));
    await wait(2);
    const low = await tape('engine-low', null, 2);
    await page.evaluate(() => window.__bench.throttle('max'));
    await wait(3);
    const max = await tape('engine-max', null, 2);
    const boost = await tape('engine-boost', (b) => b.throttle('boost'), 5);
    await page.evaluate(() => window.__bench.throttle('max'));
    await wait(3);
    const hurt = await tape('engine-damage', (b) => (b.condition = 0.12), 6);
    await page.evaluate(() => ((window.__bench.condition = 1), window.__bench.throttle('idle')));
    await wait(3);
    const up = await tape('engine-accelerate', (b) => b.throttle('accelerate'), 5);
    check(db(idle.rms) > -34, `an idling engine can be heard (${db(idle.rms).toFixed(1)} dB)`);
    check(idle.rms < low.rms && low.rms < max.rms && max.rms < boost.rms, 'the engine grows louder from idle to low, full and boost');
    check(idle.centroid < low.centroid && low.centroid < max.centroid, 'and its pitch climbs with the throttle');
    check(db(max.rms) - db(idle.rms) < 16, 'without idle ever being lost');
    check(loudest(boost) > loudest(max) + 3, `boost is much more than full throttle (+${(loudest(boost) - loudest(max)).toFixed(1)} dB)`);
    const spread = (r) => Math.sqrt(r.steps.reduce((s, v) => s + (db(v) - db(r.rms)) ** 2, 0) / r.steps.length);
    check(spread(hurt) > spread(max) * 1.6, 'a damaged engine is unsteady');
    check(up.steps.at(-5) > up.steps[3] * 1.5, 'and it can be heard to accelerate');
    check(max.mid + max.high > 0.25, 'it carries on small speakers, which have no bass');
    await page.evaluate(() => window.__bench.throttle('off'));
    await wait(3);
    const off = await tape('engine-off', null, 1);
    check(db(off.rms) < -55, 'and it stops when the ship does');
  },
  async identities({ page, tape, wait }) {
    const seen = [];
    const kinds = [['terran', 'multirole-fighter'], ['veyr', 'multirole-fighter'], ['sylari', 'multirole-fighter'], ['kharad', 'multirole-fighter'], ['terran', 'light-interceptor'], ['terran', 'bomber'], ['terran', 'experimental', 'aether']];
    await page.evaluate(() => window.__bench.throttle('max'));
    for (const [faction, shipClass, drive] of kinds) {
      await page.evaluate((k) => window.__bench.fit(k), { faction, class: shipClass, drive });
      await wait(1.6);
      seen.push({ name: `${faction} ${shipClass}`, ...(await tape(`ship-${faction}-${shipClass}`, null, 2)) });
    }
    const print = (r) => [40, 80, 160, 320, 640, 1280, 2560, 5120].map((f, i, all) => band(r, f, all[i + 1] ?? 12000));
    let least = Infinity;
    let pair = '';
    for (const [i, a] of seen.entries()) for (const b of seen.slice(i + 1)) {
      const d = Math.sqrt(print(a).reduce((s, v, k) => s + (v - print(b)[k]) ** 2, 0) / 8);
      if (d < least) [least, pair] = [d, `${a.name} and ${b.name}`];
    }
    check(least > 1.5, `no two ships sound alike (closest: ${pair}, ${least.toFixed(1)} dB apart per octave)`);
    const [light, heavy] = [seen[4], seen[5]];
    check(heavy.centroid < light.centroid, 'a bomber is deeper than an interceptor');
  },
  async guns({ tape, wait, warm }) {
    await warm('fx', ['laser', 'laser-heavy', 'plasma', 'particle', 'ion', 'siege', 'scrap', 'thorn']);
    const one = {};
    for (const id of ['pulse-laser', 'heavy-laser', 'plasma-cannon', 'particle-accelerator', 'ion-cannon', 'siege-cannon']) {
      one[id] = await tape(`gun-${id}`, (b, gun) => b.fire(gun, 0.01), 2.2, ['master'], id);
      await wait(0.5);
    }
    const { 'pulse-laser': laser, 'heavy-laser': heavy, 'plasma-cannon': plasma, 'siege-cannon': siege } = one;
    check(loudest(laser) > -26, `one laser shot has weight (${loudest(laser).toFixed(1)} dB)`);
    check(laser.low + laser.mid > 0.35, 'and a body under the crack');
    check(heavy.centroid < laser.centroid && lasts(heavy) >= lasts(laser), 'the heavy laser is deeper and longer');
    check(plasma.centroid < laser.centroid && siege.centroid < heavy.centroid, 'plasma and siege guns are deeper still');
    const burst = await tape('gun-burst', (b) => b.fire('pulse-laser', 2.5), 3);
    check(burst.peak < 0.98, `holding the trigger does not clip (${burst.peak.toFixed(2)})`);
  },
  async launchers({ tape, wait, warm }) {
    await warm('fx', ['launch-seeker', 'launch-hornet', 'launch-rocket', 'launch-torpedo', 'launch-emp', 'blast-missile', 'blast-torpedo', 'blast-emp', 'missile-pass']);
    const missile = await tape('missile', (b) => b.launch('seeker'), 4.5);
    await wait(1);
    const torpedo = await tape('torpedo', (b) => b.launch('torpedo'), 7);
    await wait(1);
    const between = (r, from, to) => Math.sqrt(r.steps.slice(from * 20, to * 20).reduce((s, v) => s + v * v, 0) / ((to - from) * 20));
    check(db(between(missile, 1, 1.8)) > -45 && db(between(torpedo, 1.5, 2.8)) > -40, 'motors can be heard between launch and impact');
    check(torpedo.low > missile.low && loudest(torpedo) >= loudest(missile) - 0.5 && lasts(torpedo) > lasts(missile), 'a torpedo is far heavier than a missile');
    check(between(torpedo, 3.2, 4.2) > between(torpedo, 2, 3) * 2, 'and it lands');
    const pass = await tape('missile-pass', (b) => b.incoming(), 4.6);
    check(loudest(pass) > -26, `a missile going past is noticed (${loudest(pass).toFixed(1)} dB)`);
    const emp = await tape('missile-emp', (b) => b.launch('emp-missile'), 4);
    check(emp.centroid > torpedo.centroid, 'an EMP missile crackles where a torpedo booms');
  },
  async damage({ tape, wait, warm }) {
    await warm('fx', ['shield-hit', 'shield-hit-heavy', 'shield-break', 'shield-up', 'hull-hit', 'hull-hit-heavy', 'pierce', 'alarm-shield', 'alarm-hull']);
    const shields = await tape('shield-collapse', (b) => b.shields(5, 12), 4.2);
    check(loudest(shields) > -22, 'shield hits and collapse are heard');
    await wait(4);
    const hull = await tape('hull-hits', (b) => b.armour(), 2.5);
    check(hull.centroid < shields.centroid || hull.low > shields.low, 'hull hits are blunter than shield hits');
  },
  async explosions({ tape, warm }) {
    await warm('fx', ['explosion-heavy', 'explosion-bomber', 'explosion-gunship', 'explosion-corvette', 'explosion-frigate', 'explosion-cruiser']);
    const size = [];
    for (const id of ['multirole-fighter', 'heavy-fighter', 'bomber', 'gunship', 'corvette', 'frigate', 'cruiser', 'battleship']) {
      const seconds = { battleship: 16, cruiser: 12, frigate: 9, corvette: 7 }[id] ?? 4;
      size.push({ id, ...(await tape(`explosion-${id}`, (b, c) => b.explode(c), seconds, ['master'], id)) });
    }
    check(lasts(size[7]) > lasts(size[0]) * 2.5, `a battleship dies for ${lasts(size[7]).toFixed(1)} s, a fighter for ${lasts(size[0]).toFixed(1)} s`);
    check(size[7].centroid < size[0].centroid, 'and far deeper');
    check(size.every((s) => s.peak < 0.98), `no explosion clips (loudest ${Math.max(...size.map((s) => s.peak)).toFixed(2)})`);
  },
  async music({ page, tape, wait }) {
    await page.evaluate(async () => {
      window.__mix({});
      window.__bench.music('terran', 'patrol', 0.3);
    });
    await page.waitForFunction(() => window.__bench.audio.rig.music.voices > 2, null, { timeout: 30000 });
    await wait(3);
    const patrol = await tape('music-patrol', null, 5);
    const change = await tape('music-to-combat', (b) => b.music('terran', 'combat', 0.9), 9);
    const holes = change.steps.slice(4).reduce(([run, most], s) => (db(s) < -50 ? [run + 1, Math.max(most, run + 1)] : [0, most]), [0, 0])[1];
    check(holes < 5, `no gap when a fight begins (longest ${holes * 50} ms)`);
    check(change.rms > patrol.rms * 1.25, 'and the music rises to it');
    const major = await tape('music-major', (b) => b.music('terran', 'major', 1), 8);
    const critical = await tape('music-critical', (b) => b.music('terran', 'critical', 1), 8);
    const won = await tape('music-victory', (b) => b.music('terran', 'victory', 0.5), 9);
    const lost = await tape('music-defeat', (b) => b.music('terran', 'defeat', 0.5), 9);
    check([major, critical, won, lost].every((r) => db(r.rms) > -36 && r.peak < 0.98), 'every state of the score plays, and none clips');
  },
  async themes({ page, tape, wait }) {
    await page.evaluate(() => window.__mix({}));
    for (const theme of ['gate', 'veyr', 'sylari', 'kharad']) {
      await page.evaluate((t) => window.__bench.music(t, t === 'gate' ? 'menu' : 'combat', 0.9), theme);
      await wait(4.5);
      const r = await tape(`music-${theme}`, null, 7);
      check(db(r.rms) > -36 && r.peak < 0.98, `${theme} has its music`);
    }
  },
  async radio({ page, tape, wait }) {
    await page.evaluate(() => window.__bench.audio.bank.warm('fx', ['radio-open', 'radio-close', 'radio-burst']));
    for (const from of ['wing', 'command', 'enemy']) {
      await wait(0.5);
      const r = await tape(`radio-${from}`, (b, f) => b.radio(f), 3, ['comms'], from);
      const level = loudest(r);
      check(level > -30 && level < -14, `${from}: the set clicks open loudly enough to notice (${level.toFixed(1)} dB)`);
      const third = Math.floor(r.steps.length / 3);
      const between = db(Math.max(...r.steps.slice(third, 2 * third)));
      check(between < -38, `${from}: then only static, and nobody speaks (${between.toFixed(1)} dB)`);
      await page.evaluate(() => window.__bench.audio.comms.clear());
    }
    // Fetch first, so the tape has the whole warning
    await page.evaluate(() => window.__bench.warning());
    await wait(4);
    const ship = await tape('ship-voice', (b) => b.warning(), 4, ['comms']);
    check(loudest(ship) > -24 && ship.mid + ship.high > 0.8, 'the ship is heard, in the range where words are');
    await page.evaluate(() => (window.__mix({}), window.__bench.throttle('boost'), window.__bench.music('terran', 'combat', 1)));
    await wait(5);
    const both = await tape('radio-in-battle', (b) => (b.fire('pulse-laser', 3), b.warning()), 4, ['master', 'comms', 'engines', 'weapons', 'music']);
    const voice = Math.max(...both.comms.steps);
    check(db(voice) > db(both.music.rms) + 3 && db(voice) > db(both.engines.rms) - 5, 'a warning stands clear of the music, and beside the engine, in a fight');
    check(both.master.peak < 0.98, `the whole mix does not clip (${both.master.peak.toFixed(2)})`);
  },
  async independence({ page, tape, wait }) {
    // Every bus at work, then each slider to nothing in turn
    await page.evaluate(() => {
      const b = window.__bench;
      window.__mix({});
      b.throttle('max');
      b.music('terran', 'combat', 1);
      window.__busy = setInterval(() => {
        b.fire('pulse-laser', 0.4);
        b.explode('multirole-fighter');
        b.audio.ui('click');
        if (!b.audio.comms.speaking) b.radio('wing');
      }, 600);
    });
    await wait(6);
    const buses = ['music', 'engines', 'weapons', 'explosions', 'environment', 'comms', 'interface'];
    for (const off of buses) {
      await page.evaluate((b) => window.__mix({ [b]: 0 }), off);
      await wait(0.4);
      const r = await tape(`without-${off}`, null, 2.6, buses);
      const others = buses.filter((b) => b !== off);
      check(db(r[off].rms) < -70 && others.every((b) => db(r[b].rms) > -70), `${off} can be turned off alone`);
    }
    await page.evaluate(() => window.__mix({ master: 0 }));
    await wait(0.5);
    check(db((await tape('silence', null, 1)).rms) < -70, 'and master turns off everything');
    await page.evaluate(() => clearInterval(window.__busy));
  },
};

function band(r, lo, hi) {
  r.spectrum ??= {};
  return (r.spectrum[lo] ??= 10 * Math.log10(shareOf(r, lo, hi) + 1e-6));
}
function shareOf({ x, rate }, lo, hi) {
  const n = 8192;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let part = 0;
  let total = 0;
  for (let at = 0; at + n <= x.length; at += n) {
    for (let i = 0; i < n; i++) (re[i] = x[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))), (im[i] = 0);
    fft(re, im);
    for (let k = 1; k < n / 2; k++) {
      const e = re[k] ** 2 + im[k] ** 2;
      total += e;
      const f = (k * rate) / n;
      if (f >= lo && f < hi) part += e;
    }
  }
  return part / total;
}

// Longest first, so that no lane is left with a long one at the end
const names = ['explosions', 'themes', 'music', 'radio', 'engine', 'independence', 'launchers', 'identities', 'guns', 'damage'].filter((j) => !only || only.split(',').includes(j));
// Sound is real time, so share it out; but a starved browser stutters, so not too thin
const lanes = Array.from({ length: Math.min(6, names.length) }, async () => {
  for (let name = names.shift(); name; name = names.shift()) await room(jobs[name]).catch((e) => check(false, `${name}: ${e.message}`));
});
await Promise.all(lanes);
console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
