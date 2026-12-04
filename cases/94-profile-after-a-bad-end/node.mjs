// npm install playwright@1.60.0
// env: CDPFLEET_DEDICATED_API_KEY, PROXY_URL
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';

const KEY = process.env.CDPFLEET_DEDICATED_API_KEY;
const PROXY = process.env.PROXY_URL;
const NAME = `case94-node-${randomBytes(4).toString('hex')}`; // one profile per run
const SITE = 'https://httpbin.org/html';
// The ways a session ends, in order. Each launch first reads what the previous end left, then writes its own values.
const ENDS = [
  { end: 'close', how: 'browser.close()' },
  { end: 'idle', how: 'inactivity_timeout 20 s', launch: { inactivity_timeout: '20s' } },
  { end: 'kill', how: 'DELETE /v1/me/threads/{id}' },
  { end: 'crash_now', how: 'browser crash right after the write', launch: { cdp: true }, crashAfter: 0 },
  { end: 'crash_after_35s', how: 'browser crash 35 s after the write', launch: { cdp: true }, crashAfter: 35 },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path) {
  const res = await fetch(`https://cdpfleet.com${path}`, { method, headers: { 'x-api-key': KEY } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const profileInfo = async () => (await api('GET', '/v1/me/profiles')).body.profiles?.find((p) => p.name === NAME);
// The node saves the profile once the session's browser has exited: wait for the next version.
async function waitForVersion(version, since) {
  for (let i = 0; i < 90; i++) {
    const p = await profileInfo();
    if (p?.version >= version && !p.in_use) return { version: p.version, bytes: p.bytes, last_error: p.last_error, save_s: Math.round((Date.now() - since) / 100) / 10 };
    await sleep(2000);
  }
  return null;
}
async function endReason(sessionId) {
  for (let i = 0; i < 15; i++) {
    const s = (await api('GET', '/v1/me/sessions?limit=50')).body.sessions?.find((x) => x.session_id === sessionId);
    if (s?.end_reason) return s.end_reason;
    await sleep(2000);
  }
  return null;
}

// Launch Chrome with the profile; a just-ended session can hold the profile or the fleet can be full for a moment.
async function launch(extra = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch('https://starter.cdpfleet.com/chrome/session', {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ proxy: PROXY, headless: true, profile: NAME, ...extra }),
    });
    const body = await res.json();
    if (res.ok) {
      const browser = extra.cdp
        ? await chromium.connectOverCDP(body.cdpUrl, { headers: { 'x-api-key': KEY } })
        : await chromium.connect(body.wsUrl, { headers: { 'x-api-key': KEY } });
      const context = browser.contexts()[0]; // the profile: a newContext() would not be saved
      return { sessionId: body.sessionId, browser, page: context.pages()[0] ?? await context.newPage() };
    }
    if (attempt === 6 || ![409, 429, 503].includes(res.status)) throw new Error(`launch ${res.status} ${body.error}`);
    await sleep(1000 * Number(res.headers.get('retry-after') || 5));
  }
}

// Proxies drop a tunnel now and then: up to two retries.
async function go(page, url) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await page.goto(url, { timeout: 60000 });
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(2000);
    }
  }
}
// A login cookie (with an expiry, as "Remember me" sets) and a localStorage value, both tagged.
async function write(page, tag) {
  await go(page, SITE);
  await page.evaluate((tag) => {
    document.cookie = `login=${tag}; max-age=2592000; path=/`;
    localStorage.setItem('cart', tag);
  }, tag);
}
async function read(page) {
  await go(page, SITE);
  return page.evaluate(() => ({ cookie: (document.cookie.match(/(?:^|; )login=([^;]+)/) || [])[1] ?? null, local: localStorage.getItem('cart') }));
}

const out = { profile_name_prefix: 'case94-', engine: 'chrome', baseline: {}, ends: [], node_crash: 'not reproduced' };
try {
  // Baseline: version 1 with tag "base", ended cleanly.
  const s0 = await launch();
  await write(s0.page, 'base');
  await s0.browser.close();
  out.baseline = await waitForVersion(1, Date.now());

  let expected = 'base';
  for (const e of ENDS) {
    const s = await launch(e.launch);
    const row = { end: e.end, how: e.how, found_at_start: await read(s.page), expected_at_start: expected };
    await write(s.page, e.end);
    const before = (await profileInfo())?.version ?? 0;
    const t = Date.now();
    if (e.end === 'close') {
      await s.browser.close();
    } else if (e.end === 'idle') {
      // Nothing more: the session ends itself 20 s after the last activity.
    } else if (e.end === 'kill') {
      row.kill_status = (await api('DELETE', `/v1/me/threads/${s.sessionId}`)).status;
    } else {
      await sleep(e.crashAfter * 1000);
      const cdp = await s.browser.newBrowserCDPSession();
      await cdp.send('Browser.crash').catch(() => {}); // the browser dies before it can answer
    }
    row.saved = await waitForVersion(before + 1, t);
    row.end_reason = await endReason(s.sessionId);
    await s.browser.close().catch(() => {});
    out.ends.push(row);
    expected = e.end;
  }
  // What the last end left.
  const last = await launch();
  out.ends.forEach((row, i) => { row.came_back = i + 1 < out.ends.length ? out.ends[i + 1].found_at_start : null; });
  out.ends.at(-1).came_back = await read(last.page);
  await last.browser.close();
} finally {
  for (let i = 0; i < 60 && (await profileInfo())?.in_use; i++) await sleep(2000);
  const del = await api('DELETE', `/v1/me/profiles/${NAME}`);
  out.deleted = del.status === 200 && (await profileInfo()) === undefined;
}
console.log(JSON.stringify(out, null, 2));
