/** Drive the real lab in a browser: live loop, every control, clean console. Run after a build. */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
await mkdir('captures', { recursive: true });
const server = await preview({ preview: { port: 4190, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
page.setDefaultTimeout(30000);
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text().slice(0, 600)));
page.on('pageerror', (e) => problems.push(e.message));
const check = (ok, label) => {
  console.log(ok ? 'ok  ' : 'FAIL', label);
  if (!ok) problems.push(label);
};
await page.goto(`${server.resolvedUrls.local[0]}?lab`);
await page.waitForSelector('.strip', { timeout: 60000 });
check(true, 'loads into the live loop');
await page.keyboard.press('p'); // software GL is slow; frozen time keeps input responsive
for (const name of await page.locator('.strip button').allInnerTexts()) {
  const label = name.split('\n').pop();
  await page.locator('.strip button', { hasText: label }).first().click();
  check((await page.locator('.strip [aria-pressed=true]').innerText()).includes(label), `scene: ${label}`);
}
await page.keyboard.press('1');
check((await page.locator('.strip [aria-pressed=true]').innerText()).includes('Gate approach'), 'number keys switch scenes');
await page.click('.tab');
for (const b of await page.locator('.chips button').all()) {
  await b.click();
  check((await b.getAttribute('aria-pressed')) === 'true', `choice: ${await b.innerText()}`);
}
for (const s of await page.locator('.slider').all()) {
  const before = await s.locator('output').innerText();
  await s.locator('input').press('ArrowRight');
  check((await s.locator('output').innerText()) !== before, `slider: ${await s.locator('span').innerText()}`);
}
for (const t of await page.locator('.toggle input').all()) {
  const before = await t.isChecked();
  await t.click();
  check((await t.isChecked()) !== before, `toggle: ${await t.evaluate((e) => e.parentElement.innerText)}`);
  await t.click();
}
await page.keyboard.press('p'); // resume
await page.click('.tab');
await page.locator('.actions button').nth(1).click();
await page.locator('.actions button').nth(2).click();
await page.keyboard.down('Space');
await page.mouse.move(450, 250);
await page.mouse.down();
await page.mouse.move(560, 280, { steps: 3 });
await page.mouse.up();
await page.mouse.wheel(0, 300);
await page.waitForTimeout(1500);
await page.keyboard.up('Space');
await page.click('.tab');
await page.waitForSelector('.stats');
console.log('     ', await page.locator('.stats').innerText(), '(software rendering)');
await page.screenshot({ path: 'captures/smoke.png' });
await page.setViewportSize({ width: 420, height: 700 });
await page.waitForTimeout(600);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
check(overflow <= 0, 'no sideways overflow on a phone-width window');
await browser.close();
await server.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : '\nclean');
process.exit(problems.length ? 1 : 0);
