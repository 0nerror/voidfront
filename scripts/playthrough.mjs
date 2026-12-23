/** Shared by the playthrough scripts: serve dist/, open it small, record every failure. */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
await mkdir('captures', { recursive: true });
const server = await preview({ preview: { port: 4192, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
export const page = await browser.newPage({ viewport: { width: 480, height: 300 } }); // small: software GL is slow
page.setDefaultTimeout(20000);
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text().slice(0, 600)));
page.on('pageerror', (e) => problems.push(e.message));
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
  await page.goto(`${server.resolvedUrls.local[0]}?capture&nebula=128`);
  await page.waitForFunction(() => window.__voidfront);
  await page.evaluate(() => window.__voidfront.loop.start());
}

export async function finish() {
  await browser.close();
  await server.close();
  console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : '\nclean');
  process.exit(problems.length ? 1 : 0);
}
