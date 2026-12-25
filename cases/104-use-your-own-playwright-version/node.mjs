// npm install playwright@1.60.0
// env: CDPFLEET_API_KEY
// Playwright's own protocol needs the client and the server on the same Playwright version. This program asks every
// browser which versions it serves, launches with and without `playwright_client`, connects with the installed client
// (1.60) and records what each connect gets: a page, or the 428 playwright_version_mismatch.
import { chromium, firefox } from 'playwright';
import { createRequire } from 'node:module';

const KEY = process.env.CDPFLEET_API_KEY;
const STARTER = 'https://starter.cdpfleet.com';
const API = 'https://cdpfleet.com';
const ENGINES = ['chrome', 'edge', 'brave', 'opera', 'whale', 'yandex', 'chromium', 'patchright', 'rebrowser', 'camoufox', 'firefox', 'webkit'];
// The installed client's version, major.minor: what `playwright_client` should say.
const CLIENT = createRequire(import.meta.url)('playwright/package.json').version.split('.').slice(0, 2).join('.');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(engine, body) {
  const res = await fetch(`${STARTER}/${engine}/session`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const end = (id) => fetch(`${API}/v1/me/threads/${id}`, { method: 'DELETE', headers: { 'x-api-key': KEY } });

// 1. Which versions each browser serves: a version none of them has (1.52) is refused before a browser starts, and
//    the refusal lists the versions that browser does have.
const engines = [];
for (const engine of ENGINES) {
  const r = await launch(engine, { playwright_client: '1.52' });
  if (r.body.sessionId) await end(r.body.sessionId);
  engines.push({ engine, status: r.status, error: r.body.error ?? null, supported: r.body.supported ?? [] });
  await sleep(700);
}

// 2. Launch, connect with the installed client, load a page, end the session.
async function attempt(label, engine, body) {
  const r = await launch(engine, body);
  const out = { label, engine, sent: body, launch_status: r.status, error: r.body.error ?? null, playwright_version: r.body.playwright_version ?? null, connect: null };
  if (r.status !== 200) { out.supported = r.body.supported ?? null; await sleep(700); return out; }
  const type = ['firefox', 'camoufox'].includes(engine) ? firefox : chromium;
  try {
    const browser = body.cdp
      ? await chromium.connectOverCDP(r.body.cdpUrl, { headers: { 'x-api-key': KEY } })
      : await type.connect(r.body.wsUrl, { headers: { 'x-api-key': KEY }, timeout: 60000 });
    const page = await browser.newPage();
    await page.goto('https://example.com/', { timeout: 45000 });
    out.connect = { ok: true, via: body.cdp ? 'cdp' : 'playwright', title: await page.title() };
    await browser.close();
  } catch (e) {
    const m = String(e.message);
    out.connect = { ok: false, via: body.cdp ? 'cdp' : 'playwright', status: Number(m.match(/\b(4\d\d)\b/)?.[1]) || null, error: m.match(/playwright_version_mismatch|unsupported_playwright_version/)?.[0] ?? null, message: m.split('\n')[0].replace(/wss:\/\/\S+ /, '').slice(0, 300) };
  }
  await end(r.body.sessionId);
  await sleep(700);
  return out;
}

const attempts = [
  await attempt('no playwright_client', 'firefox', {}),
  await attempt('playwright_client 1.64', 'firefox', { playwright_client: '1.64' }),
  await attempt(`playwright_client ${CLIENT} (the installed client)`, 'firefox', { playwright_client: CLIENT }),
  await attempt('no playwright_client', 'rebrowser', {}),
  await attempt(`playwright_client ${CLIENT} (the installed client)`, 'rebrowser', { playwright_client: CLIENT }),
  // CDP isn't Playwright's own protocol: any client version connects over CDP (Chromium browsers that offer it).
  await attempt('cdp: true, connect over CDP', 'chrome', { cdp: true }),
];

console.log(JSON.stringify({ measured_at: new Date().toISOString(), language: 'node', client: CLIENT, engines, attempts }, null, 2));
