/** Render every sound and every score offline and measure them: nothing silent, clipped or broken. */
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ server: { port: 4140 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage();
let bad = false;
page.on('pageerror', (e) => ((bad = true), console.log(e.message)));
await page.goto(`${server.resolvedUrls.local[0]}data/input/default-bindings.json`);
const rows = await page.evaluate(async () => {
  const { Synth } = await import('/src/game/audio/Synth.ts');
  const { sounds } = await fetch('/data/audio/default.json').then((r) => r.json());
  const themes = await fetch('/data/music/themes.json').then((r) => r.json());
  const Offline = OfflineAudioContext;
  const measure = async (fill, seconds) => {
    const context = new Offline(2, 44100 * seconds, 44100);
    let clock = 0; // the score writes itself ahead of the playhead, so the playhead has to move
    Object.defineProperties(context, { state: { get: () => 'running' }, currentTime: { get: () => clock } });
    context.resume = context.close = async () => {};
    window.AudioContext = function () { return context; };
    const synth = new Synth();
    synth.level = 1;
    synth.unlock();
    await fill(synth, (t) => (clock = t));
    const data = (await Offline.prototype.startRendering.call(context)).getChannelData(0);
    let peak = 0;
    let sum = 0;
    for (const v of data) {
      if (!Number.isFinite(v)) return { peak: NaN, rms: NaN };
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    return { peak, rms: Math.sqrt(sum / data.length) };
  };
  const out = [];
  for (const [id, sound] of Object.entries(sounds)) out.push({ id, ...(await measure((s) => s.play(sound), 2.2)) });
  for (const theme of themes)
    for (const [mood, intensity] of [['calm', 0.1], ['tense', 0.45], ['battle', 1]])
      out.push({
        id: `${theme.id}, ${mood}`,
        ...(await measure((s, at) => {
          const music = s.score(theme);
          music.volume = 0.5;
          music.intensity = intensity;
          for (let t = 0; t < 14; t += 1 / 30) {
            at(t);
            music.update(1 / 30);
          }
        }, 14)),
      });
  return out;
});
for (const { id, peak, rms } of rows) {
  const wrong = !(peak > 0.01 && peak <= 1);
  bad ||= wrong;
  console.log(id.padEnd(18), 'peak', peak?.toFixed(2), 'rms', rms?.toFixed(3), wrong ? 'WRONG' : '');
}
await browser.close();
await server.close();
process.exit(bad ? 1 : 0);
