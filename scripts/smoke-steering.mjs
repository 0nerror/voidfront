/** Nothing may quietly take the controls away: slow loading, a stray cursor, a fault in the sound, a lost finger, a dead graphics driver. */
import { check, finish, page, problems, start, text, until } from './playthrough.mjs';

// Sound arrives as slowly as it does over the internet
await page.route('**/audio/**', async (route) => {
  await new Promise((go) => setTimeout(go, 1500));
  await route.continue().catch(() => {});
});
await start();
// Headless Chromium crawls once the mouse is really captured, so stand in for it, with the browser's own rule about clicks
await page.evaluate(() => {
  let held = null;
  window.asked = [];
  const set = (el) => { held = el; document.dispatchEvent(new Event('pointerlockchange')); };
  Object.defineProperty(document, 'pointerLockElement', { get: () => held });
  document.exitPointerLock = () => held && set(null);
  Element.prototype.requestPointerLock = async function () {
    const granted = navigator.userActivation.isActive && !window.stubborn;
    window.asked.push(granted);
    if (!granted) throw new DOMException('A user gesture is required', 'NotAllowedError');
    set(this);
  };
  window.__voidfront.stage.pipeline.render = () => {};
});
const game = (fn) => page.evaluate(`((g) => (${fn}))(window.__voidfront)`);
const flying = () => until(() => window.__voidfront.phase === 'flying' && window.__voidfront.sim.time > 0.2);
/** Whether this makes the ship turn right, then left. */
const steers = async (push) => {
  await push(1);
  const right = await until(() => window.__voidfront.sim.player.flight.angularVelocity.y < -0.2);
  await push(-1);
  return right && (await until(() => window.__voidfront.sim.player.flight.angularVelocity.y > 0.2));
};
const cursor = (side) => page.mouse.move(240 + side * 100, 150);
const captured = (side) => page.evaluate((x) => { for (let i = 0; i < 4; i++) window.dispatchEvent(new MouseEvent('mousemove', { movementX: x * 120, movementY: 0 })); }, side);

await page.evaluate(() => window.__kit.career('commonwealth', 0));
await page.getByRole('button', { name: /continue/i }).first().click();
await page.locator('.board button').first().click();
await text('Launch').click();
const clicked = Date.now();
check(await flying(), 'a mission starts while its sound is still arriving');
check(Date.now() - clicked > 5000, 'after longer than a browser remembers a click');
check(await game('g.input.captured'), 'and still has the mouse');
check(await steers(captured), 'which steers');

await page.evaluate(() => { window.stubborn = true; const g = window.__voidfront; g.pause(); g.resume(); });
check(!(await game('g.input.captured')) && (await steers(cursor)), 'refused the mouse, the cursor steers instead');
await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseleave')));
check(await until(() => document.querySelector('.hud').innerText.includes('Mouse outside the view')), 'a cursor that strays says so');
await page.keyboard.down('KeyD');
check(await until(() => !document.querySelector('.hud').innerText.includes('Mouse outside the view')), 'unless the keyboard is steering');
await page.keyboard.up('KeyD');
await page.evaluate(() => (window.stubborn = false));
await page.keyboard.press('KeyW');
check(await until(() => window.__voidfront.input.captured), 'the next key press takes the mouse back');
check(await steers(captured), 'and it steers');

await page.evaluate(() => {
  const { audio } = window.__voidfront;
  window.mend = audio.update;
  audio.update = () => { throw new Error('sound test fault'); };
});
check(await steers(captured), 'a fault in the sound does not stop the ship');
await page.evaluate(() => { const { sim } = window.__voidfront; window.__voidfront.audio.update = window.mend; const step = sim.step; sim.step = () => { sim.step = step; throw new Error('one bad frame'); }; });
check(await steers(captured), 'nor does one bad frame');

const touch = (type, id, x) => page.evaluate(([t, pointerId, clientX]) => document.querySelector('canvas').dispatchEvent(new PointerEvent(t, { pointerId, pointerType: 'touch', isPrimary: true, clientX, clientY: 150, bubbles: true })), [type, id, x]);
await touch('pointerdown', 7, 200); // and never lifted, as far as the page is told
check(await steers(async (side) => { await touch('pointerdown', 8 + side, 200); await touch('pointermove', 8 + side, 200 + side * 70); }), 'a finger the browser lost does not block the next');

await page.evaluate(() => document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost')));
check(await until(() => document.body.innerText.includes('graphics driver stopped')), 'a lost graphics driver is explained');
// The faults above were staged
for (let i = problems.length; i--; ) if (/sound test fault|one bad frame/.test(problems[i])) problems.splice(i, 1);
await finish();
