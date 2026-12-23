/**
 * Render deterministic stills of the graphics lab for visual review.
 *   npm run build && npm run capture -- --shots gate-approach,skirmish --time 2 --out captures
 * Needs a Chromium that `playwright` can launch; falls back to software GL.
 */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const shots = arg('shots', 'gate-approach,chase,portrait,leviathan,basilarch,skirmish,debris-belt').split(',');
const [width, height] = arg('size', '1280x720').split('x').map(Number);
const out = arg('out', 'captures');
const time = Number(arg('time', '1.5'));
const settings = JSON.parse(arg('settings', '{}'));
const tag = arg('tag', '');
const boost = process.argv.includes('--boost');
const ui = process.argv.includes('--ui');

await mkdir(out, { recursive: true });
const server = await preview({ preview: { port: 4179, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('dpr', '1')) });
let failed = false;
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') {
    if (/GPU stall|software/i.test(m.text())) return;
    failed ||= m.type() === 'error';
    console.log(`[${m.type()}]`, m.text().slice(0, 1600));
  }
});
page.on('pageerror', (e) => {
  failed = true;
  console.log('[pageerror]', e.message);
});
await page.goto(`${server.resolvedUrls.local[0]}?lab&capture&nebula=${arg('nebula', '768')}`);
await page.waitForFunction(() => window.__voidfrontLab, null, { timeout: 240000 });
if (!ui) await page.addStyleTag({ content: '.ui{display:none}' });
for (const shot of shots) {
  const t0 = Date.now();
  await page.evaluate(
    ([id, seconds, extra, boosting]) => {
      const lab = window.__voidfrontLab;
      lab.setBoost(boosting);
      lab.apply({ ...lab.settings, ...extra, shot: id });
      lab.still(seconds);
    },
    [shot, time, settings, boost],
  );
  const file = `${out}/${shot}${tag ? `-${tag}` : ''}.png`;
  await page.screenshot({ path: file, timeout: 120000 });
  console.log(file, `${Date.now() - t0}ms`);
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
