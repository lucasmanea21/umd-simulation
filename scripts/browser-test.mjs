import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function testApp(run) {
  const executablePath = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium']
    .find(path => path && existsSync(path));
  if (!executablePath) throw new Error('Set CHROME to a Chrome or Chromium executable.');
  if (!existsSync(new URL('../dist/index.html', import.meta.url))) throw new Error('Run npm run build first.');
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 0 } });
  let browser;
  const failures = [];
  let passed = 0;
  try {
    browser = await chromium.launch({
      executablePath, headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
    });
    const check = (description, condition) => {
      if (!condition) throw new Error(description);
      passed++;
      console.log('PASS', description);
    };
    const newClient = async (label, options) => {
      const page = await browser.newPage({ viewport: { width: 480, height: 320 }, ...options });
      page.on('pageerror', error => failures.push(`${label}: ${error.message}`));
      page.on('console', message => {
        if (message.type() === 'error') failures.push(`${label}: ${message.text()}`);
      });
      return page;
    };
    const load = async (page, params) => {
      const url = new URL(server.resolvedUrls.local[0]);
      url.search = new URLSearchParams(params);
      await page.goto(url.href, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 60_000 });
    };
    await run({ browser, check, newClient, load });
    check(`zero console or page errors${failures.length ? '\n' + failures.join('\n') : ''}`, failures.length === 0);
    console.log(`${passed} checks passed`);
  } finally {
    try { await browser?.close(); }
    finally { await server.close(); }
  }
}

export function waitFor(page, predicate, arg) {
  return page.waitForFunction(predicate, arg, { timeout: 30_000, polling: 100 });
}
