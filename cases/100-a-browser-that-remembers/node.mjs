// Node.js 18+ with playwright@1.60.0. env: CDPFLEET_DEDICATED_API_KEY (a paid plan: private tabs come with paid plans)
// A private tab given to an AI agent and taken back:
//   1. save a private tab (a browser of ours with its own profile) and make an Agent (CDP) link for it;
//   2. the "agent" — here plain Playwright, connectOverCDP on the link — sets a cookie and leaves on another page;
//   3. while it drives, the owner asks for a link to watch it;
//   4. the agent lets go, the owner turns the link off;
//   5. the owner reopens the tab from code: it comes back on the agent's page, with the agent's cookie;
//   6. the tab is deleted (profile and all).
import { chromium } from 'playwright';

const KEY = process.env.CDPFLEET_DEDICATED_API_KEY;
const API = 'https://cdpfleet.com';
const START = 'https://httpbin.org/cookies';
const BOOK = 'https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html';
const COOKIE = `node-${Date.now()}`; // a value only this run knows
const t0 = Date.now();
const at = () => Math.round((Date.now() - t0) / 100) / 10;

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'x-api-key': KEY, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(90000),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const cookies = async (page) => JSON.parse(await page.locator('body').innerText()).cookies;
const out = { measured_at: new Date().toISOString(), language: 'node', steps: [] };
const step = (name, data) => out.steps.push({ step: name, at_s: at(), ...data });

// 1. A private tab and an Agent (CDP) link to it: 10 minutes of browser time, valid for an hour.
const created = await call('POST', '/v1/me/private-tabs', { name: 'case 100 node', url: START });
const tab = created.json.tab;
step('save the tab', { status: created.status, browser: tab.browser, start_page: tab.url });
try {
  const shared = await call('POST', `/v1/me/private-tabs/${tab.id}/shares`, { mode: 'cdp', minutes: 10, expires_in_hours: 1, label: 'case 100 agent' });
  const link = shared.json.share;
  // The link is a key to the tab: print its host only.
  step('make an agent link', { status: shared.status, mode: link.mode, minutes: link.minutes, link_host: new URL(link.cdp_url).host });

  // 2. The agent: any CDP client given the link. Its first read of <link>/json/version opens the tab.
  let t = Date.now();
  const agent = await chromium.connectOverCDP(link.cdp_url);
  const context = agent.contexts()[0];
  const page = context.pages()[0] || await context.newPage();
  step('agent connects', { connect_ms: Date.now() - t, contexts: agent.contexts().length });
  await page.goto(`https://httpbin.org/cookies/set?case100=${COOKIE}`);
  step('agent sets a cookie', { url: page.url(), cookies: await cookies(page) });

  // 3. The owner watches while the agent drives.
  const watch = await call('POST', `/v1/me/private-tabs/${tab.id}/watch`, {});
  step('owner asks to watch', { status: watch.status, driver: watch.json.driver?.label || null, watch_link_host: watch.json.watch_url ? new URL(watch.json.watch_url).host : null });

  await page.goto(BOOK);
  step('agent opens a book page', { url: page.url(), title: await page.title(), price: await page.locator('.price_color').first().innerText() });
  await agent.close(); // the agent lets go; the tab stays open on the link's minutes until the link is turned off
  const after = (await call('GET', '/v1/me/private-tabs')).json.tabs.find((x) => x.id === tab.id);
  step('agent disconnects', { saved_page: after.session?.pages?.[after.session.active]?.url || null, driver: after.driver?.label || null });

  // 4. The owner turns the link off, which ends the tab's browser and keeps where it was.
  const revoked = await call('DELETE', `/v1/me/private-tabs/${tab.id}/shares/${link.id}`);
  const off = (await call('GET', '/v1/me/private-tabs')).json.tabs.find((x) => x.id === tab.id);
  step('owner turns the link off', { status: revoked.status, driver: off.driver?.label || null, resume_url: off.resume_url, links_left: off.shares.length });

  // 5. The owner reopens it from code (what MCP open_private_tab does): the tab's launch options, a session with them.
  t = Date.now();
  const opts = (await call('POST', `/v1/me/private-tabs/${tab.id}/launch`, {})).json;
  // The link's browser takes a moment to end after the link is turned off: until then the profile is in use (409).
  let res;
  let busy = 0;
  for (;;) {
    res = await fetch(`https://starter.cdpfleet.com/${opts.browser}/session`, {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ headless: 'new', ...opts.launch }), // launch = { profile, proxy }
    });
    if (res.status !== 409 || busy >= 30) break;
    busy++;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!res.ok) throw new Error(`launch failed: ${res.status} ${await res.text()}`);
  const { wsUrl } = await res.json();
  const owner = await chromium.connect(wsUrl, { headers: { 'x-api-key': KEY } });
  const mine = owner.contexts()[0] || await owner.newContext();
  const p2 = await mine.newPage();
  await p2.goto(opts.url);
  step('owner reopens the tab', { reopen_ms: Date.now() - t, profile_in_use_retries: busy, browser: opts.browser, url: p2.url(), title: await p2.title(), proxy: opts.launch.proxy });
  await p2.goto(START);
  step('owner reads the cookies', { cookies: await cookies(p2) });
  await owner.close();
  await call('DELETE', `/v1/me/private-tabs/${tab.id}/driver`);
} finally {
  // 6. Delete the tab and its profile.
  const del = await call('DELETE', `/v1/me/private-tabs/${tab.id}`);
  step('delete the tab', { status: del.status });
}
out.cookie_value = COOKIE;
out.total_s = at();
console.log(JSON.stringify(out, null, 2));
