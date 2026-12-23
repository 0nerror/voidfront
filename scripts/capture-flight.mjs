/**
 * Deterministic stills of the game, flown by the autopilot. Run after a build.
 *   npm run capture:flight -- --at chase@4,cockpit@17 --size 1280x720 [--no-hud] [--nerve 0.8] [--sector ambush-belt]
 * Each entry is view@seconds after launch.
 */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const [width, height] = arg('size', '1280x720').split('x').map(Number);
await mkdir('captures', { recursive: true });
const server = await preview({ preview: { port: 4181, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('dpr', '1')), hasTouch: process.argv.includes('--touch'), isMobile: process.argv.includes('--touch') });
let failed = false;
page.on('console', (m) => m.type() === 'error' && ((failed = true), console.log(m.text().slice(0, 1500))));
page.on('pageerror', (e) => ((failed = true), console.log(e.message)));
await page.goto(`${server.resolvedUrls.local[0]}?capture&nebula=${arg('nebula', '512')}`);
await page.waitForFunction(() => window.__voidfront, null, { timeout: 120000 });
if (process.argv.includes('--no-hud')) await page.addStyleTag({ content: '.ui{display:none}' });
for (const entry of arg('at', 'chase@4,cockpit@4').split(',')) {
  const [view, seconds] = entry.split('@');
  await page.evaluate(([v, s, n, sector]) => window.__voidfront.still(s, v, n, sector), [view, Number(seconds), Number(arg('nerve', '0.8')), arg('sector', 'ambush-belt')]);
  await page.waitForTimeout(60);
  const file = `captures/flight-${view}-${seconds}${arg('tag', '')}.png`;
  await page.screenshot({ path: file, timeout: 120000 });
  console.log(file);
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
