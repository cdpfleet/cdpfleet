// Node.js 18+ with playwright@1.60.0. env: CDPFLEET_DEDICATED_API_KEY (Reach a protected page comes with paid plans)
// A marketplace search behind a bot check, three ways, one after another:
//   1. plain: a headless Chrome of ours opens it straight away;
//   2. Reach a protected page: the tool tries its browser setups one by one, each on a fresh residential IP, until
//      one gets through, and hands back how (browser, launch options, proxy token, cookies, browser identity);
//   3. reuse: your own Playwright session started with what it handed back opens the page again.
import { chromium, firefox } from 'playwright';

const KEY = process.env.CDPFLEET_DEDICATED_API_KEY;
const API = 'https://cdpfleet.com';
const URL = 'https://www.etsy.com/search?q=desk%20lamp';
const H = { 'x-api-key': KEY, 'content-type': 'application/json' };
const t0 = Date.now();
const out = { measured_at: new Date().toISOString(), language: 'node', url: URL };

// A page counts as reached when it answers below 400 with more than 1,500 characters of text (the tool's own rule).
async function look(page, res, ms) {
  const text = await page.locator('body').innerText().catch(() => '');
  return { http_status: res?.status() ?? null, title: await page.title(), text_chars: text.length, mentions_query: /desk lamp/i.test(text), seconds: Math.round((Date.now() - ms) / 100) / 10 };
}
async function session(engine, launch) {
  const res = await fetch(`https://starter.cdpfleet.com/${engine}/session`, { method: 'POST', headers: H, body: JSON.stringify(launch) });
  if (!res.ok) throw new Error(`launch ${engine}: ${res.status} ${await res.text()}`);
  const { wsUrl } = await res.json();
  return (engine === 'camoufox' || engine === 'firefox' ? firefox : chromium).connect(wsUrl, { headers: { 'x-api-key': KEY } });
}

// 1. Plain: headless Chrome on the plan's own exit, straight to the page.
let ms = Date.now();
const plain = await session('chrome', { headless: 'new' });
try {
  const page = await (await plain.newContext()).newPage();
  const res = await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null);
  await page.waitForTimeout(5000);
  out.plain = await look(page, res, ms);
} finally { await plain.close(); }

// 2. Reach a protected page. A run takes minutes: the first answer is usually 202, then poll the run.
ms = Date.now();
let run = await (await fetch(`${API}/v1/tools/reach-page`, { method: 'POST', headers: H, body: JSON.stringify({ url: URL, country: 'us', max_attempts: 6, expect: { text: 'desk lamp' } }) })).json();
while (run.status === 'running' || run.status === 'queued') {
  run = await (await fetch(`${API}/v1/tools/runs/${run.run_id}?wait=50`, { headers: H })).json();
}
const r = run.result || {};
out.reach = {
  ok: r.ok ?? false, learned: r.learned ?? null, tried_first: r.order?.[0] ?? null,
  attempts: (r.attempts || []).map((a) => ({ recipe: a.recipe, outcome: a.outcome, where: a.where, http_status: a.http_status, block: a.block?.vendor || null, seconds: a.seconds })),
  winner: r.strategy_used?.recipe ?? null, engine: r.reuse?.browser ?? null, seconds: r.seconds, resi_mb: r.resi_mb,
  cookies: r.cookies?.cookies?.length ?? 0, has_ua_override: Boolean(r.reuse?.user_agent_override), expires_at: r.reuse?.expires_at ?? null,
};

// 3. Reuse: the same browser, launch options and sticky residential IP (the proxy token), the run's cookies,
//    and, for Chromium setups, its context options and browser identity. Valid while that IP lives.
//    The sticky exit can fail a connection now and then (a TLS or tunnel error page): then try once more on the same IP.
const reached = (x) => x.http_status === 200 && x.text_chars > 1500;
if (r.ok && r.reuse) {
  out.reuse_failed = [];
  for (let n = 1; n <= 2; n++) {
    ms = Date.now();
    const own = await session(r.reuse.browser, r.reuse.launch);
    try {
      // Chromium setups hand back their context options (locale, timezone, screen); Camoufox makes its own from the IP.
      const { defaultBrowserType, ...options } = r.reuse.context || {};
      const context = await own.newContext({ ...options, storageState: r.cookies });
      const page = await context.newPage();
      if (r.reuse.user_agent_override) await (await context.newCDPSession(page)).send('Emulation.setUserAgentOverride', r.reuse.user_agent_override);
      let error = null;
      const res = await page.goto(r.final_url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => { error = e.message.split('\n')[0].slice(0, 160); return null; });
      await page.waitForTimeout(5000);
      const seen = { browser: r.reuse.browser, try: n, ...(await look(page, res, ms)), error };
      if (reached(seen) || n === 2) { out.reuse = seen; break; }
      out.reuse_failed.push(seen);
    } finally { await own.close(); }
  }
}
out.total_s = Math.round((Date.now() - t0) / 1000);
console.log(JSON.stringify(out, null, 2));
