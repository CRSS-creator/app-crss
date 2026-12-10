import { readdirSync, mkdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
function discover(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? discover(path) : /\.test\.(cjs|mjs)$/.test(entry.name) ? [path] : [];
  });
}
const files = discover(join(root, 'tests')).sort();
if (!files.length) throw new Error('No regression tests found; refusing a false success.');
mkdirSync(join(root, 'test-results'), { recursive: true });
console.log(`Running ${files.length} test files; no production database or external email is used.`);
const result = spawnSync(process.execPath, [
  '--require', './tests/helpers/block-network.cjs',
  '--test', '--test-concurrency=2', '--test-timeout=180000',
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=junit', '--test-reporter-destination=test-results/regression.xml',
  ...files.map(file => relative(root, file)),
], { cwd: root, env: { ...process.env, TZ: 'Europe/Warsaw' }, stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
