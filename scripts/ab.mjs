// Developer A/B profiler: alternates render variants inside ONE page (so machine load hits both equally) and prints fps.
//   node scripts/ab.mjs <tier> <pose x,z,yaw|spawn> variant1,variant2,...   (variants: base, ground, bldg, sky, trees, detail, all)
import { chromium } from 'playwright-core';
import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 5293, strictPort: false }, logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`${server.resolvedUrls.local[0]}?autostart=1&q=${process.argv[2] ?? 'med'}`);
await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
if (process.argv[3] && process.argv[3] !== 'spawn') await page.evaluate((p) => window.__umdDebug.player.spawn(...p), process.argv[3].split(',').map(Number));
await page.waitForTimeout(1000);
await page.evaluate(() => {
  const { scene } = window.__umdDebug; const L = [];
  scene.traverse((o) => { if (o.isMesh || o.isInstancedMesh) L.push(o); });
  const any = L.find((o) => o.name === 'terrain'); const Lambert = Object.getPrototypeOf(any.material).constructor;
  const plain = new Lambert({ vertexColors: true });
  const groups = { terrain: L.filter((o) => o.name === 'terrain'), overlay: L.filter((o) => o.name === 'ground overlay'), ground: L.filter((o) => o.name === 'terrain' || o.name === 'ground overlay'), bldg: L.filter((o) => o.userData.isBuilding), trees: L.filter((o) => o.name === 'trees') };
  const orig = new Map(L.map((o) => [o, o.material]));
  const sky = scene.children.find((c) => c.renderOrder === 10);
  window.__apply = (v) => {
    for (const [o, m] of orig) o.material = m; if (sky) sky.visible = true; for (const o of groups.trees) o.layers.set(0); window.__umdDebug.lm.root.traverse((o) => o.layers.set(0)); window.__umdDebug.detail.root.traverse((o) => o.layers.set(0));
    const set = (g) => groups[g].forEach((o) => { o.material = plain; });
    const parts = v.split('+');
    for (const p of parts) { if (['ground', 'bldg', 'terrain', 'overlay'].includes(p)) set(p); if (p === 'sky' && sky) sky.visible = false; if (p === 'trees') groups.trees.forEach((o) => o.layers.set(1)); if (p === 'kit') window.__umdDebug.lm.root.traverse((o) => o.layers.set(1)); if (p === 'detail') window.__umdDebug.detail.root.traverse((o) => o.layers.set(1)); }
  };
});
const variants = (process.argv[4] ?? 'base,ground,bldg,sky').split(',');
const res = Object.fromEntries(variants.map((v) => [v, []]));
for (let i = 0; i < 3; i++) for (const v of variants) {
  await page.evaluate((v) => window.__apply(v === 'base' ? '' : v), v); await page.waitForTimeout(400);
  res[v].push(+(await page.evaluate(() => window.__umd.sampleFps(2500))).toFixed(1));
}
for (const v of variants) console.log(v.padEnd(14), res[v].join(' '), 'median', [...res[v]].sort((a, b) => a - b)[1]);
await browser.close(); await server.close();
