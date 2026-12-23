/** Dispose the lab and confirm Three.js reports no geometries or textures left on the GPU. */
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 4195, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
await page.goto(`${server.resolvedUrls.local[0]}?capture&nebula=128`);
await page.waitForFunction(() => window.__voidfrontLab, null, { timeout: 45000 });
const result = await page.evaluate(() => {
  const lab = window.__voidfrontLab;
  lab.still(1);
  const memory = lab.pipeline.renderer.info.memory;
  const before = { ...memory };
  lab.dispose();
  return new Promise((r) => setTimeout(() => r({ before, after: { ...memory } }), 100));
});
await browser.close();
await server.close();
console.log(JSON.stringify(result));
process.exit(result.after.geometries + result.after.textures === 0 ? 0 : 1);
