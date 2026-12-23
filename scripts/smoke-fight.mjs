/** Fight the dogfight in a browser: weapons on every device, waves, victory, defeat, records. */
import { check, finish, instantAction, page, plugInPad, start, text, until } from './playthrough.mjs';

await start();
// Headless Chromium crawls once the mouse is captured, even on an empty page. smoke-flight covers capture.
await page.evaluate(() => (HTMLElement.prototype.requestPointerLock = () => Promise.reject(new Error('refused'))));
await instantAction();
const pressed = (t) => text(t).getAttribute('aria-pressed').then((v) => v === 'true');
check(await pressed('Dogfight'), 'the dogfight is offered first');
await plugInPad();
await text('Easy').click();
check(await pressed('Easy'), 'difficulty can be chosen');
await text('Fight').click();
check(await until(() => window.__voidfront.phase === 'flying' && window.__voidfront.sim.encounter), 'Fight starts the encounter');
const sim = (fn) => page.evaluate(`(() => { const s = window.__voidfront.sim, p = s.player, a = p.arms; return (${fn})(s, p, a); })()`);
const simUntil = (fn) => until((f) => { const s = window.__voidfront.sim; return new Function('s', 'p', 'a', `return ${f}`)(s, s.player, s.player.arms); }, fn);
await page.keyboard.down('Space');
check(await simUntil('s.encounter.shots > 3 && a.energy < a.def.capacitor'), 'Space fires the guns and drains the capacitor');
await page.keyboard.up('Space');
await page.mouse.move(240, 150);
await page.mouse.down();
const fired = await sim('(s) => s.encounter.shots');
check(await until((n) => window.__voidfront.sim.encounter.shots > n + 2, fired), 'so does the left mouse button');
await page.mouse.up();
check(await simUntil('s.hostiles.length === 1 && p.target === s.hostiles[0]'), 'the first interceptor arrives and is targeted');
await page.keyboard.press('KeyZ');
check(await simUntil("a.missile.weapon.guidance === 'none'"), 'Z changes missile type');
await page.keyboard.down('KeyF');
check(await simUntil('a.missile.ammo < a.missile.capacity'), 'F fires a rocket');
await page.keyboard.up('KeyF');
await page.keyboard.press('KeyZ');
// Hold the enemy in front, so locking does not depend on flying well
await page.evaluate(() => {
  const g = window.__voidfront; const step = g.sim.step.bind(g.sim);
  g.sim.step = (c, dt) => { const [h] = g.sim.hostiles, f = g.sim.player.flight; if (h) h.flight.position.copy(f.getForward(h.flight.position.clone()).multiplyScalar(g.standoff ?? 300).add(f.position)); step(c, dt); };
  g.sim.world.bodies.length = 0;
});
check(await simUntil('a.lock >= 1'), 'keeping the target ahead locks it');
check(await until(() => document.querySelector('[data-hud="lock"]').textContent === 'Locked' && document.querySelector('.mark-target.locked')), 'and the HUD says so');
await page.screenshot({ path: 'captures/smoke-fight.png' });
await page.mouse.down({ button: 'right' });
check(await simUntil('a.missile.ammo < a.missile.capacity'), 'the right mouse button fires a seeker');
await page.mouse.up({ button: 'right' });
await page.keyboard.press('KeyG', { delay: 200 });
check(await simUntil('a.decoys < a.def.decoys'), 'G drops a flare');
await sim('(s, p) => { p.target = null; }');
await page.keyboard.press('Tab');
check(await simUntil('p.target !== null'), 'Tab picks a target');
await page.evaluate(() => (window.pad.buttons[7].value = 1));
const padShots = await sim('(s) => s.encounter.shots');
check(await until((n) => window.__voidfront.sim.encounter.shots > n + 2, padShots), 'gamepad: the right trigger fires');
await page.evaluate(() => (window.pad.buttons[7].value = 0));
const audio = await page.evaluate(() => window.__voidfront.audio.rig?.context.state);
check(audio === 'running', 'sound is on after the first click');
check(await simUntil('s.encounter.kills > 0 || (s.hostiles[0]?.damage(999, s.events, p), false)'), 'the kill is counted');
for (let i = 0; i < 2; i++) {
  check(await simUntil(`s.encounter.wave === ${i + 1} && s.hostiles.length === ${i + 2}`), `wave ${i + 2} arrives with ${i + 2}`);
  await sim('(s, p) => { for (const h of s.hostiles) h.damage(999, s.events, p); }');
}
check(await until(() => document.querySelector('.debrief.won')), 'winning opens the debrief');
check((await page.locator('.debrief').innerText()).includes('new'), 'with a new best time');
await page.screenshot({ path: 'captures/smoke-debrief.png' });
await text('Fight again').click();
check(await until(() => window.__voidfront.phase === 'flying' && window.__voidfront.sim.encounter.wave === -1), 'Fight again starts over');
await sim('(s, p) => { p.damage(999, s.events); }');
check(await until(() => document.querySelector('.debrief.lost')), 'losing opens the debrief too');
await text('Back to title').click();
check(await until(() => window.__voidfront.phase === 'title'), 'and back to the title');
await instantAction();
check((await page.locator('.best').innerText()).includes(':'), 'the best time is remembered');

await finish();
