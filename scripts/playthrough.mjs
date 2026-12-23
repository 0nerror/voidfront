/** Shared by the playthrough scripts: serve dist/, open it small, record every failure. */
import { mkdir } from 'node:fs/promises';
import { openGame } from './lib.mjs';

await mkdir('captures', { recursive: true });
// Small: software GL is slow
const { page, problems, close } = await openGame({ width: Number(process.env.WIDTH ?? 480), height: Number(process.env.HEIGHT ?? 300), query: 'capture&nebula=128' });
page.setDefaultTimeout(20000);
export { page, problems };
export const check = (ok, label) => {
  console.log(ok ? 'ok  ' : 'FAIL', label);
  if (!ok) problems.push(label);
};
export const state = () =>
  page.evaluate(() => {
    const { sim, input, settings } = window.__voidfront;
    const f = sim.player.flight;
    const nose = f.getForward(f.position.clone());
    return { nose: nose.toArray(), speed: f.speed, lever: input.lever, boost: f.boostCharge, view: settings.view, z: f.position.z, time: sim.time, captured: input.captured };
  });
export const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 20000 }).then(() => true, () => false);
export const text = (t) => page.getByRole('button', { name: t, exact: true });
/** A stand-in gamepad: no hardware here, but the path from browser API to ship is real. */
export const plugInPad = () =>
  page.evaluate(() => {
    window.pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false })) };
    navigator.getGamepads = () => [window.pad];
  });

export async function start() {
  await page.waitForFunction(() => window.__voidfront, null, { timeout: 60000 });
  await page.evaluate(() => window.__voidfront.loop.start());
}
/** From the title to the two activities that need no career. */
export const instantAction = () => text('Instant action').click();

export async function finish() {
  await close();
  console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : '\nclean');
  process.exit(problems.length ? 1 : 0);
}
