/**
 * Pictures of every screen between flights, for looking at. Run after a build.
 *   node scripts/screens.mjs [--size 1280x720] [--touch] [--tag -wide] [--only board,hangar] [--campaign 1]
 */
import { mkdir } from 'node:fs/promises';
import { arg, flag, openGame } from './lib.mjs';

const only = arg('only', '').split(',').filter(Boolean);
const [width, height] = arg('size', '1280x720').split('x').map(Number);
await mkdir('captures', { recursive: true });
const { page, close, problems } = await openGame({ width, height, touch: flag('touch'), query: 'nebula=512' });
const shot = async (name) => {
  if (only.length > 0 && !only.includes(name)) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `captures/ui-${name}${arg('tag', '')}.png`, timeout: 60000 });
  console.log(`captures/ui-${name}${arg('tag', '')}.png`);
};
const press = (name) => page.getByRole('button', { name, exact: false }).first().click({ timeout: 60000 });

await page.getByRole('button', { name: 'New campaign' }).waitFor({ timeout: 90000 });
await shot('title');
await press('New campaign');
await page.locator('.houses button').nth(Number(arg('campaign', '0'))).click();
await shot('campaigns');
await press('Begin');
await page.locator('.roombar').waitFor({ timeout: 60000 });
await page.waitForTimeout(1500);
await shot('board');
await page.locator('.board button').first().click();
await shot('briefing');
await press('Back');
await page.locator('.roombar nav button', { hasText: 'Hangar' }).click();
await shot('hangar');
await page.locator('.mounts button').nth(2).click();
await page.locator('.shelf').scrollIntoViewIfNeeded();
await shot('shelf');
await press('Buy a ship');
await page.locator('.yard button').nth(2).click();
await page.waitForTimeout(800);
await shot('yard');
await page.locator('.roombar nav button', { hasText: 'Squadron' }).click();
await shot('squad');
await page.locator('.roombar nav button', { hasText: 'Database' }).click();
await page.waitForTimeout(800);
await shot('fleet');
await press('People');
await shot('people');
await press('Archive');
await page.locator('.slab summary').first().click();
await shot('archive');
await press('Options');
await shot('options');
await close();
if (problems.length > 0) {
  console.log(problems.join('\n'));
  process.exit(1);
}
