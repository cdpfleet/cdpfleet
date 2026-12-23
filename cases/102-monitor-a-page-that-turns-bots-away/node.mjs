// Node.js 18+ (no packages). env: CDPFLEET_DEDICATED_API_KEY (Best coverage comes with dedicated plans of 2+ threads)
// The same marketplace search watched by two monitors, one after the other:
//   1. a plain monitor: each check reads the page with a plain browser of the Functions service;
//   2. a monitor with Best coverage ("browser": "best"): each check reaches the page through real browser setups on
//      residential IPs first, and says in last_coverage which setup got through, on which attempt.
// A new monitor checks right away; the program waits for that first check, prints it, and deletes the monitor.
const KEY = process.env.CDPFLEET_DEDICATED_API_KEY;
const API = 'https://cdpfleet.com';
const URL = 'https://www.etsy.com/search?q=desk%20lamp';
const H = { 'x-api-key': KEY, 'content-type': 'application/json' };
const t0 = Date.now();
const out = { measured_at: new Date().toISOString(), language: 'node', url: URL };

async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: body ? H : { 'x-api-key': KEY }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(j)}`);
  return j;
}

// Create a monitor, wait for its first check (every 10 s, up to 20 minutes), delete it. → what the check said
async function firstCheck(body) {
  const ms = Date.now();
  const { monitor_id: id } = await call('POST', '/v1/monitors', body);
  try {
    let m = await call('GET', `/v1/monitors/${id}`);
    while (m.checks === 0 && Date.now() - ms < 20 * 60000) {
      await new Promise((r) => setTimeout(r, 10000));
      m = await call('GET', `/v1/monitors/${id}`);
    }
    const c = m.last_coverage;
    return {
      status: m.last_status, error: m.last_error, seconds: Math.round((Date.now() - ms) / 1000),
      ...(c ? { coverage: { recipe: c.recipe, name: c.name, attempt: c.attempt, tried_first: c.tried_first, learned: c.learned, attempts: c.attempts.map((a) => ({ recipe: a.recipe, outcome: a.outcome })) } } : {}),
    };
  } finally { await call('DELETE', `/v1/monitors/${id}`); }
}

const watch = { url: URL, format: 'text', every: '1h' };
out.plain = await firstCheck(watch);
out.best = await firstCheck({ ...watch, browser: 'best' });
out.total_s = Math.round((Date.now() - t0) / 1000);
console.log(JSON.stringify(out, null, 2));
