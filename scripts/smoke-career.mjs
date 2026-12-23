/** A career in a browser: new campaign, briefing, launch, orders, victory, debrief, shopping, saving, reloading, a choice, an ending. */
// Run with WIDTH=568 HEIGHT=320 to match the smallest phones, on their side
import { check, finish, page, start, text, until } from './playthrough.mjs';

const press = (name) => page.getByRole('button', { name }).first().click();
const phase = (p) => until((x) => window.__voidfront.phase === x, p);
/** Let the computer finish the flight, as fast as this machine can simulate it. */
const flyItOut = () =>
  page.evaluate(() => {
    const g = window.__voidfront;
    g.opening = 0;
    g.engagePilot(0.8, 'elite');
    g.sim.player.harm = 0;
    for (let i = 0; i < 60 * 500 && g.phase === 'flying'; i++) g.fixedUpdate(1 / 60);
    return g.sim.mission.state;
  });
const credits = async () => Number((await page.locator('.purse').innerText()).replace(/\D/g, ''));

await start();
await press('New campaign');
await page.locator('.houses button').nth(1).click();
check((await page.locator('.premise h2').innerText()) === 'The Iron Picket', 'campaigns can be compared before one is chosen');
await page.locator('.houses button').nth(0).click();
await text('Easy').click();
await text('Begin').click();
check(await phase('hangar'), 'Begin opens the ready room');
check((await page.locator('.board li').count()) === 1, 'only the first mission is open');
await page.locator('.board button').first().click();
check((await page.locator('.briefing .lines li').count()) > 1, 'the briefing is spoken by the squadron');
check((await page.locator('.map g').count()) > 3, 'and drawn on a map');
await text('Launch').click();
check(await phase('flying'), 'Launch starts the mission');
check(await until(() => document.querySelector('.objectives li.active')), 'the objectives are on the HUD');
check(await until(() => window.__voidfront.sim.crafts.some((c) => c.name === 'Ferry')), 'the wing is there');
check(await until(() => document.querySelector('.comms')), 'and talking');
await page.evaluate(() => (window.__voidfront.opening = 0));
await page.keyboard.press('Digit4');
check(await until(() => document.querySelector('.comms')?.innerText.length > 0), 'they answer an order');
await page.keyboard.press('KeyP');
check(await phase('paused'), 'P pauses');
await text('Restart the mission').click();
check(await phase('flying'), 'and the mission can be restarted');
check((await flyItOut()) === 'over', 'the mission runs to its end');
check(await until(() => document.querySelector('.debrief.mission.won')), 'winning opens the debrief');
await page.screenshot({ path: 'captures/smoke-career-debrief.png' });
const earned = Number((await page.locator('.debrief .total dd').innerText()).replace(/\D/g, ''));
await text('Return to base').click();
check(await phase('hangar'), 'back at the ready room');
check((await credits()) === 3000 + earned, 'with the pay in the account');
check((await page.locator('.board li').count()) === 2, 'and the next mission open');

await text('Hangar').click();
await page.locator('.mounts button', { hasText: /shield/i }).click();
const before = await credits();
await page.locator('.shelf button:not(:disabled)', { hasText: 'Buy for' }).first().click();
check(await until((n) => Number(document.querySelector('.purse').textContent.replace(/\D/g, '')) < n, before), 'a system can be bought and fitted');
const after = await credits();
await text('Buy a ship').click();
check((await page.locator('.yard button').count()) > 8, 'the yard lists ships of several makers');
await text('Squadron').click();
check((await page.locator('.squad article').count()) >= 5, 'the squadron is five people or more');
await text('Database').click();
await text('Archive').click();
check((await page.locator('.slab details').count()) > 5, 'the archive has entries');
await text('Save a copy').click();
check(await until(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Saved')), 'a copy can be saved');

await page.reload();
await start();
await press('Continue');
check(await phase('hangar'), 'after a reload, Continue returns to the ready room');
check((await credits()) === after, 'with everything as it was');
await text('Title').click();
await phase('title');
await text('Saved games').click();
check((await page.locator('.saves li').count()) === 2, 'the copy and the automatic save are both listed');
await text('Delete').first().click();
await text('Really delete').click();
check(await until(() => document.querySelectorAll('.saves li').length === 1), 'a save can be deleted, after being asked twice');
await text('Back').click();

// The last mission of a campaign, won but not yet decided when the page was closed
await page.evaluate(() => window.__kit.career('expanse', 6));
await page.reload();
await start();
await press('Continue');
await phase('hangar');
check((await page.locator('.choice button').count()) >= 2, 'a choice left open is asked again');
await page.screenshot({ path: 'captures/smoke-career-choice.png' });
await page.locator('.choice button').first().click();
await text('See what came of it').click();
check(await until(() => document.querySelector('.ending')), 'the last choice brings the ending');
await page.screenshot({ path: 'captures/smoke-career-ending.png' });
for (let i = 0; i < 20 && (await text('Next').count()) > 0; i++) await text('Next').click();
await text('The end').click();
check(await phase('title'), 'and the ending leads back to the title');
await press('New campaign');
check((await page.locator('.premise').innerText()).includes('Endings seen: 1 of 6'), 'where it is remembered');

await finish();
