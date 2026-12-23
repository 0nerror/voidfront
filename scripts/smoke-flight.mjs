/** Play the built game in a browser: menus, real key and mouse input, options, both views. */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
await mkdir('captures', { recursive: true });
const server = await preview({ preview: { port: 4192, strictPort: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 } }); // small: software GL is slow
page.setDefaultTimeout(20000);
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text().slice(0, 600)));
page.on('pageerror', (e) => problems.push(e.message));
const check = (ok, label) => {
  console.log(ok ? 'ok  ' : 'FAIL', label);
  if (!ok) problems.push(label);
};
const state = () =>
  page.evaluate(() => {
    const { sim, input, settings } = window.__voidfront;
    const f = sim.flight;
    const nose = f.getForward(f.position.clone());
    return { nose: nose.toArray(), speed: f.speed, lever: input.lever, boost: f.boostCharge, view: settings.view, z: f.position.z, time: sim.time, captured: input.captured };
  });
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 20000 }).then(() => true, () => false);
const text = (t) => page.getByRole('button', { name: t, exact: true });

await page.goto(`${server.resolvedUrls.local[0]}?capture&nebula=128`);
await page.waitForFunction(() => window.__voidfront);
await page.evaluate(() => window.__voidfront.loop.start());
await text('Fly').click();
check(await until(() => window.__voidfront.phase === 'flying'), 'Fly starts the game');
check((await state()).captured, 'the mouse is captured');

let before = await state();
await page.keyboard.down('KeyW');
check(await until((l) => window.__voidfront.input.lever > l + 0.2, before.lever), 'W raises the throttle');
await page.keyboard.up('KeyW');
await page.keyboard.down('KeyD');
check(await until(() => window.__voidfront.sim.flight.angularVelocity.y < -0.3), 'D yaws right');
await page.keyboard.up('KeyD');
await page.keyboard.down('ShiftLeft');
check(await until(() => window.__voidfront.sim.flight.boostCharge < 0.8 && window.__voidfront.sim.flight.speed > 180), 'Shift boosts past normal top speed');
await page.keyboard.up('ShiftLeft');
// Synthetic pointer moves cancel themselves out under capture, so send movement events directly
const nudge = (x, y) => page.evaluate(([movementX, movementY]) => window.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY })), [x, y]);
const stick = () => page.evaluate(() => ({ ...window.__voidfront.input.stick }));
const settled = () => until(() => Math.abs(window.__voidfront.sim.flight.angularVelocity.x) < 0.03);
await nudge(0, -150);
check(Math.abs((await stick()).y - 0.6) < 0.01, 'captured mouse: moving up pushes the stick up');
check(await until(() => window.__voidfront.sim.flight.angularVelocity.x > 0.3), 'and raises the nose');
await nudge(0, 150);
check(await settled(), 'moving back stops the turn');
await page.keyboard.press('KeyV');
check(await until(() => window.__voidfront.settings.view === 'cockpit'), 'V switches to the cockpit');
await page.waitForTimeout(400);
await page.screenshot({ path: 'captures/smoke-cockpit.png' });
await page.keyboard.press('KeyV');
await page.keyboard.press('KeyX');
check(await until(() => window.__voidfront.input.lever === 0), 'X cuts the throttle');

await page.keyboard.press('KeyP');
check(await until(() => window.__voidfront.phase === 'paused'), 'P pauses');
check(!(await state()).captured, 'pausing gives the mouse back');
before = await state();
await page.waitForTimeout(400);
check((await state()).time === before.time, 'time stops while paused');
await text('Controls and options').click();
const row = page.locator('.bindings button', { hasText: 'Boost (hold)' });
await row.click();
await page.keyboard.press('KeyB');
check((await row.innerText()).includes('B'), 'a control can be rebound');
await page.locator('.bindings button', { hasText: 'Glide (hold)' }).click();
await page.keyboard.press('Escape');
check((await page.locator('.bindings button', { hasText: 'Glide (hold)' }).innerText()).includes('C'), 'Esc cancels rebinding');
for (const t of await page.locator('.options .toggle input').all()) {
  const was = await t.isChecked();
  await t.click();
  check((await t.isChecked()) !== was, `option: ${await t.evaluate((e) => e.parentElement.innerText)}`);
  await t.click();
}
for (const s of await page.locator('.options .slider input').all()) {
  const was = await s.inputValue();
  await s.press('ArrowLeft');
  check((await s.inputValue()) !== was, `slider: ${await s.evaluate((e) => e.parentElement.querySelector('span').innerText)}`);
}
await text('Done').click();
await text('Resume').click();
check(await until(() => window.__voidfront.phase === 'flying'), 'Resume continues');
await page.evaluate(() => (window.__voidfront.sim.flight.boostCharge = 1));
await page.keyboard.down('KeyB');
check(await until(() => window.__voidfront.sim.flight.boosting), 'the new boost key works');
await page.keyboard.up('KeyB');
check((await state()).captured, 'resuming captures the mouse again');
await page.evaluate(() => document.exitPointerLock());
check(await until(() => window.__voidfront.phase === 'paused'), 'losing the mouse pauses');
await text('Restart the run').click();
check(await until(() => window.__voidfront.phase === 'flying' && window.__voidfront.sim.flight.position.z > 800), 'Restart returns to the start');
await page.keyboard.press('KeyP');
// An embedded page may refuse capture: the cursor itself becomes the stick
await page.evaluate(() => (HTMLElement.prototype.requestPointerLock = () => Promise.reject(new Error('refused'))));
await text('Resume').click();
await until(() => window.__voidfront.phase === 'flying');
await page.mouse.move(240, 60, { steps: 3 });
check(!(await state()).captured && (await stick()).y > 0.7, 'uncaptured mouse: cursor above centre pushes the stick up');
check(await until(() => window.__voidfront.sim.flight.angularVelocity.x > 0.3), 'and raises the nose');
await page.mouse.move(240, 150);
check(await settled(), 'centring the cursor stops the turn');
// Stand-in gamepad and touches: no hardware here, but the whole path from browser API to ship is real
await page.evaluate(() => {
  window.pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false })) };
  navigator.getGamepads = () => [window.pad];
  window.pad.axes[0] = 1;
});
check(await until(() => window.__voidfront.sim.flight.angularVelocity.y < -0.3), 'gamepad: left stick right yaws right');
await page.evaluate(() => (window.pad.axes[0] = 0));
await page.evaluate(() => (window.pad.buttons[9].value = 1));
check(await until(() => window.__voidfront.phase === 'paused'), 'gamepad: Start pauses');
await page.evaluate(() => (window.pad.buttons[9].value = 0));
await page.waitForTimeout(300);
await page.evaluate(() => (window.pad.buttons[9].value = 1));
check(await until(() => window.__voidfront.phase === 'flying'), 'and resumes');
const touch = (type, x, y) =>
  page.evaluate(([t, clientX, clientY]) => document.querySelector('canvas').dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX, clientY, bubbles: true })), [type, x, y]);
await touch('pointerdown', 200, 150);
await touch('pointermove', 200, 80);
check((await stick()).y > 0.9, 'touch: dragging up pushes the stick up');
await touch('pointerup', 200, 80);
check((await stick()).y === 0, 'touch: letting go centres it');
await page.keyboard.press('KeyP');
await text('Quit to title').click();
check(await until(() => window.__voidfront.phase === 'title'), 'Quit returns to the title');
await text('Graphics lab').click();
await page.waitForFunction(() => window.__voidfrontLab);
check(true, 'the lab opens from the title');
await text('Back to flight').click();
check(await until(() => document.querySelector('.menu') !== null), 'and returns');

await browser.close();
await server.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : '\nclean');
process.exit(problems.length ? 1 : 0);
