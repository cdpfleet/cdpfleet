// Node 20+ (fetch), no packages needed.
// env: CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
const STARTER = 'https://starter.cdpfleet.com';
const API = 'https://cdpfleet.com';
const KEY = process.env.CDPFLEET_DEDICATED_API_KEY;
const PROXY = process.env.PROXY_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const at = () => Math.round((Date.now() - t0) / 100) / 10;

// One launch request. Nobody connects in this case, so a launched session is ended by the caller.
async function launchOnce(body, key = KEY) {
  const res = await fetch(`${STARTER}/chromium/session`, {
    method: 'POST',
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ headless: true, record: false, proxy: PROXY, ...body }),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, error: j.error ?? null, retry_after: res.headers.get('retry-after'), session_id: j.sessionId ?? null };
}

// The retry client.
//   429 (your own limit: threads, launch rate, quotas) -> wait exactly Retry-After, then try again.
//   503 (the fleet is busy or full)                    -> wait Retry-After, doubling per try, plus up to 20 % jitter.
//   anything else that isn't 200 (400, 401, 403, 402)  -> don't retry: the same request gets the same answer.
//   Give up when the next wait would end past the deadline.
async function launchWithRetry(body, { key = KEY, deadlineS = 30 } = {}) {
  const start = Date.now();
  const attempts = [];
  for (let n = 1; ; n++) {
    const r = await launchOnce(body, key);
    const a = { at_s: at(), status: r.status, error: r.error, retry_after: r.retry_after };
    attempts.push(a);
    if (r.status === 200) return { session_id: r.session_id, attempts };
    const ra = Number(r.retry_after);
    let wait;
    if (r.status === 429 && ra > 0) wait = ra;
    else if (r.status === 503) wait = Math.min((ra > 0 ? ra : 5) * 2 ** (n - 1), 60) * (1 + Math.random() * 0.2);
    else { a.decision = 'give up: not retryable'; return { session_id: null, attempts }; }
    if ((Date.now() - start) / 1000 + wait > deadlineS) { a.decision = 'give up: deadline'; return { session_id: null, attempts }; }
    a.decision = `wait ${wait.toFixed(1)} s`;
    await sleep(wait * 1000);
  }
}

const end = (id) => fetch(`${API}/v1/me/threads/${id}`, { method: 'DELETE', headers: { 'x-api-key': KEY } });
const threadsLeft = async () => (await (await fetch(`${API}/v1/me/threads`, { headers: { 'x-api-key': KEY } })).json()).threads.length;

const out = { language: 'node' };
const held = [];
try {
  // 1. Use every thread of the plan.
  out.threads = (await (await fetch(`${API}/v1/me`, { headers: { 'x-api-key': KEY } })).json()).subscription.threads;
  while (held.length < out.threads) {
    const r = await launchWithRetry({});
    if (!r.session_id) throw new Error(`could not fill: ${JSON.stringify(r.attempts.at(-1))}`);
    held.push(r.session_id);
  }
  out.filled = held.length;

  // 2. With every thread busy and nothing about to end, a short deadline makes the client give up.
  const short = await launchWithRetry({}, { deadlineS: 2.5 });
  if (short.session_id) held.push(short.session_id);
  out.deadline = { deadline_s: 2.5, attempts: short.attempts, got_session: short.session_id !== null };

  // 3. Another job finishes 3.5 s from now and frees a thread; meanwhile one more launch retries.
  const freeAt = Date.now() + 3500;
  const freeing = (async () => { await sleep(freeAt - Date.now()); await end(held.shift()); out.freed_at_s = at(); })();
  const extra = await launchWithRetry({});
  await freeing;
  if (extra.session_id) held.push(extra.session_id);
  out.extra = { attempts: extra.attempts, got_session: extra.session_id !== null };
} finally {
  for (const id of held.splice(0)) await end(id);
}

// 4. Answers that a retry can't fix: a bad option and a bad key, each tried once.
out.bad_option = await launchWithRetry({ memory: 5 });
out.bad_key = await launchWithRetry({}, { key: 'cdpfleet_not_a_real_key' });
for (const r of [out.bad_option, out.bad_key]) if (r.session_id) await end(r.session_id);

await sleep(3000);
out.threads_left = await threadsLeft();
out.measured_at = new Date().toISOString().slice(0, 10);
console.log(JSON.stringify(out, null, 2));
