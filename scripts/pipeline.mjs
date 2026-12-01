// npm run pipeline            -> fetch (only what is missing in pipeline/cache/), build, validate
// npm run pipeline -- --refetch   -> delete cache and refetch everything from the network
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.includes('--refetch')) rmSync(join(ROOT, 'pipeline/cache'), { recursive: true, force: true });
for (const step of ['fetch', 'build', 'validate']) {
  console.log(`\n=== pipeline: ${step} ===`);
  const r = spawnSync('node', [join(ROOT, 'pipeline', `${step}.mjs`)], { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0) { console.error(`pipeline step "${step}" failed`); process.exit(r.status ?? 1); }
}
