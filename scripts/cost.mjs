/** What the largest battles cost to draw and simulate: draw calls, triangles, and simulation time per step. */
import { arg, openGame } from './lib.mjs';

const { page, problems, close } = await openGame({ width: 960, height: 540, query: 'capture&nebula=256' });
await page.waitForFunction(() => window.__voidfront, null, { timeout: 90000 });
for (const id of arg('mission', 't4-corrigan-stands,t6-the-long-watch,v6-hold-the-door,k5-cut-the-big-one').split(',')) {
  console.log(id, JSON.stringify(await page.evaluate(async (m) => {
    const g = window.__voidfront;
    await g.still(60, 'chase', 0.8, window.__kit.mission(m));
    g.sim.player.harm = 0;
    const { info } = g.stage.pipeline.renderer;
    info.autoReset = false;
    info.reset();
    g.render(1, 1 / 60);
    const { calls, triangles } = info.render;
    info.autoReset = true;
    const from = performance.now();
    for (let i = 0; i < 300; i++) g.fixedUpdate(1 / 60);
    return { ships: g.sim.crafts.filter((c) => c.alive).length, calls, triangles, 'ms per step': +((performance.now() - from) / 300).toFixed(3) };
  }, id)));
}
await close();
if (problems.length > 0) { console.log(problems.join('\n')); process.exit(1); }
