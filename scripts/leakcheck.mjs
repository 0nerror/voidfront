/** Dispose each engine and confirm Three.js reports no geometries or textures left on the GPU. */
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 4195, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const check = async (query, handle) => {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  await page.goto(`${server.resolvedUrls.local[0]}?${query}capture&nebula=128`);
  await page.waitForFunction((h) => window[h], handle, { timeout: 60000 });
  return page.evaluate(async (h) => {
    const engine = window[h];
    if (h === '__voidfront') {
      // Through every kind of scene, so that what one leaves behind shows up
      for (const id of ['t4-corrigan-stands', 's6-the-listening']) await engine.still(1, 'cockpit', 0.8, window.__kit.mission(id));
      await engine.enterHangar('kharad', window.__kit.ship('khx-jackal'));
      engine.render(1, 0.016);
    } else engine.still(1, 'cockpit');
    const memory = engine.stage.pipeline.renderer.info.memory;
    const before = { ...memory };
    engine.dispose();
    return new Promise((r) => setTimeout(() => r({ engine: h, before, after: { ...memory } }), 100));
  }, handle);
};
const results = await Promise.all([check('lab&', '__voidfrontLab'), check('', '__voidfront')]);
await browser.close();
await server.close();
for (const r of results) console.log(JSON.stringify(r));
process.exit(results.every((r) => r.after.geometries + r.after.textures === 0) ? 0 : 1);
