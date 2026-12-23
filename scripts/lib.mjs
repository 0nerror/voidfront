/** Shared by every browser script: command line arguments, and the built game open in a page. */
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');

export const flag = (name) => process.argv.includes(`--${name}`);
export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

/** `problems` collects every console error and uncaught exception. */
export async function openGame({ width = 1280, height = 720, dpr = 1, touch = false, query = '', init } = {}) {
  // Below 5060, which browsers refuse to open
  const server = await preview({ preview: { port: 4200 + Math.floor(Math.random() * 800), strictPort: false }, logLevel: 'error' });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text().slice(0, 1500)));
  page.on('pageerror', (e) => problems.push(e.stack ?? e.message));
  if (init) await page.addInitScript(init);
  await page.goto(`${server.resolvedUrls.local[0]}${query ? `?${query}` : ''}`);
  return { page, problems, close: async () => { await browser.close(); await server.close(); } };
}
