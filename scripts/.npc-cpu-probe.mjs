import { chromium } from 'playwright-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 5296 }, logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(server.resolvedUrls.local[0] + '?mp=off&q=med&' + (process.argv[2] ?? 't=09:55&day=mon'));
await page.waitForFunction(() => window.__umd?.ready, null, { timeout: 120000 });
await page.waitForTimeout(3000);
console.log(JSON.stringify(await page.evaluate(() => window.__umd.extra().npc)));
await browser.close(); server.httpServer.close();
