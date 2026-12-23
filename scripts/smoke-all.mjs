/** Every playthrough at once, each in its own browser. Prints what went wrong; fails if anything did. */
import { spawn } from 'node:child_process';

const runs = ['flight', 'fight', 'career', 'steering'].map(
  (name) =>
    new Promise((done) => {
      let out = '';
      const run = spawn(process.execPath, [`scripts/smoke-${name}.mjs`]);
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (d) => (out += d));
      run.on('close', (code) => {
        const lines = out.split('\n');
        const passed = lines.filter((l) => l.startsWith('ok ')).length;
        console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name}: ${passed} checks passed`);
        if (code !== 0) console.log(lines.filter((l) => !l.startsWith('ok ')).join('\n'));
        done(code === 0);
      });
    }),
);
process.exit((await Promise.all(runs)).every(Boolean) ? 0 : 1);
