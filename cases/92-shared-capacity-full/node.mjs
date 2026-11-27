// Node 20+ (fetch), no packages needed.
// env: CDPFLEET_API_KEY (a shared plan), COMMUNITY_API_KEY (the free Community plan),
//      CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
const STARTER = 'https://starter.cdpfleet.com';
const API = 'https://cdpfleet.com';
const PROXY = process.env.PROXY_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const at = () => Math.round((Date.now() - t0) / 100) / 10;

// One launch request; the answer is all we look at (nobody connects, so the session is ended right after).
async function launch(key, body) {
  const res = await fetch(`${STARTER}/chromium/session`, {
    method: 'POST',
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ headless: true, record: false, ...body }),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, error: j.error ?? null, retry_after: res.headers.get('retry-after'), in_use: j.in_use ?? null, session_id: j.sessionId ?? null };
}
const end = (key, id) => fetch(`${API}/v1/me/threads/${id}`, { method: 'DELETE', headers: { 'x-api-key': key } });
const threadsLeft = async (key) => (await (await fetch(`${API}/v1/me/threads`, { headers: { 'x-api-key': key } })).json()).threads.length;

// What a client should do with each answer.
function meaning(r) {
  if (r.status === 200) return 'launched';
  if (r.status === 503 && /capacity_full$/.test(r.error)) return 'the fleet is full: wait Retry-After and try again';
  if (r.status === 429 && r.error === 'threads_exceeded') return 'your own plan is at its thread cap: end a session or wait for one';
  if (r.status === 429 && r.error === 'rate_limited') return 'too many launches a second: slow down';
  return 'other';
}

// 1. A shared plan: launch, and on a full fleet wait as Retry-After says, at most 4 tries.
async function sharedPlan() {
  const key = process.env.CDPFLEET_API_KEY;
  const attempts = [];
  for (let i = 0; i < 4; i++) {
    const r = await launch(key, { proxy: PROXY });
    attempts.push({ at_s: at(), status: r.status, error: r.error, retry_after: r.retry_after, meaning: meaning(r) });
    if (r.status === 200) { await end(key, r.session_id); break; }
    if (!(r.status === 503 && r.retry_after)) break;
    if (i < 3) await sleep(Number(r.retry_after) * 1000);
  }
  return { attempts, got_session: attempts.at(-1).status === 200, threads_left: await threadsLeft(key) };
}

// 2. The free Community plan, on the Community proxy (no proxy given): one launch.
async function communityPlan() {
  const key = process.env.COMMUNITY_API_KEY;
  const r = await launch(key, {});
  if (r.status === 200) await end(key, r.session_id);
  return { status: r.status, error: r.error, retry_after: r.retry_after, meaning: meaning(r), threads_left: await threadsLeft(key) };
}

// 3. A dedicated plan: fill its own threads, then ask for one more.
async function dedicatedPlan() {
  const key = process.env.CDPFLEET_DEDICATED_API_KEY;
  const threads = (await (await fetch(`${API}/v1/me`, { headers: { 'x-api-key': key } })).json()).subscription.threads;
  const held = [];
  try {
    while (held.length < threads) {
      const r = await launch(key, { proxy: PROXY });
      if (r.status === 200) held.push(r.session_id);
      else if (r.status === 429 && r.error === 'rate_limited') await sleep(Number(r.retry_after || 1) * 1000);
      else throw new Error(`hold ${r.status} ${r.error}`);
      await sleep(300);
    }
    const over = await launch(key, { proxy: PROXY });
    if (over.status === 200) held.push(over.session_id);
    return { threads, held: Math.min(held.length, threads), over_cap: { status: over.status, error: over.error, retry_after: over.retry_after, in_use: over.in_use, meaning: meaning(over) } };
  } finally {
    for (const id of held) await end(key, id);
  }
}

const out = { language: 'node' };
out.shared = await sharedPlan();
out.community = await communityPlan();
out.dedicated = await dedicatedPlan();
await sleep(3000);
out.dedicated.threads_left = await threadsLeft(process.env.CDPFLEET_DEDICATED_API_KEY);
out.measured_at = new Date().toISOString().slice(0, 10);
console.log(JSON.stringify(out, null, 2));
