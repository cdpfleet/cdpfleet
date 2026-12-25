// env: CDPFLEET_API_KEY, PW_152, PW_164 (directories holding playwright-core 1.52.0 and 1.64.1)
// Once, not per language: real Playwright 1.52 and 1.64 clients on the connect URL, which reads the client's version
// from its user-agent and starts a matching server, or refuses one no browser has. Records each result in once.json.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const KEY = process.env.CDPFLEET_API_KEY;
const CLIENTS = { '1.52': process.env.PW_152, '1.64': process.env.PW_164 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
for (const [client, dir] of Object.entries(CLIENTS)) {
  const pw = createRequire(path.join(dir, 'x.js'))('playwright-core');
  const installed = createRequire(path.join(dir, 'x.js'))('playwright-core/package.json').version;
  for (const engine of ['firefox', 'rebrowser', 'camoufox']) {
    const type = ['firefox', 'camoufox'].includes(engine) ? pw.firefox : pw.chromium;
    const t0 = performance.now();
    const out = { client: installed, engine, ok: false };
    try {
      const browser = await type.connect(`wss://router01.cdpfleet.com/connect/${engine}`, { headers: { 'x-api-key': KEY }, timeout: 60000 });
      const page = await browser.newPage();
      await page.goto('https://example.com/', { timeout: 45000 });
      Object.assign(out, { ok: true, title: await page.title(), browser_version: browser.version() });
      await browser.close();
    } catch (e) {
      const m = String(e.message).split('\n')[0].replace(/wss:\/\/\S+ /, '');
      Object.assign(out, { status: Number(m.match(/\b(4\d\d)\b/)?.[1]) || null, error: m.match(/[a-z_]+_playwright_version|playwright_version_mismatch/)?.[0] ?? null, message: m.slice(0, 300) });
    }
    out.seconds = Math.round((performance.now() - t0) / 100) / 10;
    results.push(out);
    await sleep(1500);
  }
}
writeFileSync(new URL('./once.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
