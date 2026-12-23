/**
 * Puts the game on https://0nerror.github.io/voidfront/. GitHub Pages serves the `gh-pages` branch, which holds only the
 * built game: this replaces what is there. Commit first, as the page is stamped with the commit it came from.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) throw new Error('Commit your changes first');
const from = git('rev-parse', '--short', 'HEAD');
execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
for (const file of ['LICENSE.txt', 'THIRD-PARTY.txt']) copyFileSync(file, `dist/${file}`);
// Serve the files as they are
writeFileSync('dist/.nojekyll', '');

// A scratch index, so neither the working copy nor what is staged in it is touched
const scratch = mkdtempSync(join(tmpdir(), 'deploy-'));
try {
  const env = { ...process.env, GIT_INDEX_FILE: join(scratch, 'index'), GIT_DIR: resolve(git('rev-parse', '--git-dir')), GIT_WORK_TREE: resolve('dist') };
  const site = (...args) => execFileSync('git', args, { encoding: 'utf8', env, cwd: 'dist' }).trim();
  site('add', '--all', '--force', '.');
  // One commit with no history: old builds are large, and `main` can make any of them again
  const commit = site('commit-tree', site('write-tree'), '-m', `Build of ${from}`);
  git('push', '--force', 'origin', `${commit}:refs/heads/gh-pages`);
  console.log(`Sent ${from}. The page updates in a minute or two.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
