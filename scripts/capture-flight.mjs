/**
 * Deterministic stills of the game, flown by the autopilot. Run after a build.
 *   npm run capture:flight -- --at chase@4,cockpit@17 [--mission t4-corrigan-stands | --sector ambush-belt]
 *     [--size 1280x720] [--no-hud] [--nerve 0.8] [--tag -x] [--touch]
 * Each entry is view@seconds after launch. Several missions may be given, separated by commas.
 */
import { mkdir } from 'node:fs/promises';
import { arg, flag, openGame } from './lib.mjs';

const [width, height] = arg('size', '1280x720').split('x').map(Number);
await mkdir('captures', { recursive: true });
const { page, problems, close } = await openGame({ width, height, dpr: Number(arg('dpr', '1')), touch: flag('touch'), query: `capture&nebula=${arg('nebula', '512')}` });
await page.waitForFunction(() => window.__voidfront && window.__kit, null, { timeout: 120000 });
if (flag('no-hud')) await page.addStyleTag({ content: '.ui{display:none}' });
for (const mission of arg('mission', '').split(',')) {
  for (const entry of arg('at', 'chase@4,cockpit@4').split(',')) {
    const [view, seconds] = entry.split('@');
    await page.evaluate(
      async ([v, s, nerve, id, sector]) => window.__voidfront.still(s, v, nerve, id ? window.__kit.mission(id) : window.__kit.instantAction(sector, 'normal')),
      [view, Number(seconds), Number(arg('nerve', '0.8')), mission, arg('sector', 'ambush-belt')],
    );
    await page.waitForTimeout(900); // captions fade in and hit flashes fade out
    const file = `captures/flight-${mission ? `${mission.slice(0, 2)}-` : ''}${view}-${seconds}${arg('tag', '')}.png`;
    await page.screenshot({ path: file, timeout: 120000 });
    console.log(file);
  }
}
await close();
if (problems.length > 0) {
  console.log(problems.join('\n'));
  process.exit(1);
}
