// Contact sheet of ships as the hangar shows them: npm run build && node scripts/ships.mjs out/ [id-prefix ...]
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out = 'ships', ...wanted] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const all = readdirSync('data/ships').map((f) => JSON.parse(readFileSync(`data/ships/${f}`, 'utf8')));
const list = all.filter((s) => wanted.length === 0 || wanted.some((w) => s.id.startsWith(w)));
const server = await preview({ preview: { port: 4170, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 600)));
page.on('pageerror', (e) => console.log(e.message));
await page.goto(`${server.resolvedUrls.local[0]}?capture&nebula=256`);
await page.waitForFunction(() => window.__voidfront);
await page.addStyleTag({ content: '.ui{display:none}' });
for (const def of list) {
  await page.evaluate(async (id) => {
    const def = window.__kit.ship(id);
    const g = window.__voidfront;
    g.aside.set(0, 0);
    await g.enterHangar(def.faction === 'ancient' ? 'terran' : def.faction, def);
    for (let i = 0; i < 4; i++) g.render(1, 1 / 60);
  }, def.id);
  await page.screenshot({ path: `${out}/${def.id}.png` });
}
await browser.close();
await server.close();
process.exit(0);
