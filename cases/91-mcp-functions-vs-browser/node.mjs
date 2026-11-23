// npm install @modelcontextprotocol/sdk@1.32.2
// env: CDPFLEET_API_KEY, PROXY_URL
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MCP = new URL('https://cdpfleet.com/mcp');
const API = 'https://cdpfleet.com';
const KEY = process.env.CDPFLEET_API_KEY;
const PROXY = process.env.PROXY_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const since = new Date(Date.now() - 60000).toISOString();

// The same two reads both ways: the page as text, plus a few values picked by CSS selector.
const TARGETS = [
  { name: 'book', url: 'https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html', pick: { title: 'h1', price: '.price_color', stock: '.availability' } },
  { name: 'wikipedia', url: 'https://en.wikipedia.org/wiki/Web_scraping', pick: { title: 'h1', updated: '#footer-info-lastmod' } },
];
// evaluate calls an arrow function given as text.
const pickIn = (pick) => `() => { const q = (s) => document.querySelector(s)?.textContent.trim() ?? null; return { ${Object.entries(pick).map(([k, s]) => `${k}: q(${JSON.stringify(s)})`).join(', ')} }; }`;

// A script authenticates with its API key as a bearer token (assistants use OAuth instead).
async function connect(name) {
  const transport = new StreamableHTTPClientTransport(MCP, { requestInit: { headers: { authorization: `Bearer ${KEY}` } } });
  const client = new Client({ name, version: '1.0.0' });
  await client.connect(transport);
  return { client, transport };
}

// One tool call, timed; the text of its result.
async function call(client, log, name, args = {}) {
  const t = Date.now();
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  log.push({ tool: name, ms: Date.now() - t, error: Boolean(r.isError) });
  return { text, error: Boolean(r.isError) };
}

// A shared proxy drops the odd connection: one retry of a failed page load.
async function retried(client, log, name, args) {
  const r = await call(client, log, name, args);
  return r.error ? call(client, log, name, args) : r;
}

// The account's history: a Function call is a "function:scrape" record, a browser its own session.
// Billed thread-seconds = (ended_at - started_at) × weight.
async function history(match) {
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${API}/v1/me/sessions?from=${encodeURIComponent(since)}&limit=200`, { headers: { 'x-api-key': KEY } });
    const found = ((await r.json()).sessions || []).filter(match);
    if (found.length && found.every((s) => s.ended_at)) return found.map((s) => ({ engine: s.engine, weight: s.weight, thread_seconds: Math.round((Date.parse(s.ended_at) - Date.parse(s.started_at)) * s.weight / 100) / 10 }));
    await sleep(2000);
  }
  return [];
}
const total = (records) => Math.round(records.reduce((a, r) => a + r.thread_seconds, 0) * 10) / 10;

// ---- 1. Functions: one scrape call per page, no browser to drive.
async function functions() {
  const log = [];
  const { client, transport } = await connect('cdpfleet-case-91');
  const start = new Date();
  const reads = [];
  for (const t of TARGETS) {
    const r = await retried(client, log, 'scrape', { url: t.url, formats: ['markdown'], extract: t.pick });
    // "200 <url>\n\nextract: {…}\n\n--- markdown ---\n…"
    const extract = /extract: (\{[\s\S]*?\n\})/.exec(r.text)?.[1];
    reads.push({ page: t.name, status: r.text.split(' ')[0], picked: extract ? JSON.parse(extract) : null, text_chars: r.text.split('--- markdown ---\n')[1]?.length ?? 0 });
  }
  const end = new Date();
  await transport.terminateSession();
  await client.close();
  const billed = await history((s) => s.engine === 'function:scrape' && Date.parse(s.started_at) >= start - 1000 && Date.parse(s.started_at) <= end);
  return { reads, wall_ms: end - start, records: billed.length, thread_seconds: total(billed), calls: log };
}

// ---- 2. Driving a browser: launch, then navigate + evaluate + snapshot per page, then close.
// pauseMs stands in for the model thinking between tool calls; the browser is billed meanwhile.
async function browser(pauseMs) {
  const log = [];
  const { client, transport } = await connect('cdpfleet-case-91');
  const start = Date.now();
  const launched = await call(client, log, 'launch_browser', { browser: 'chromium', headless: true, proxy: PROXY, record: false });
  const sessionId = /session ([0-9a-f-]{36})/.exec(launched.text)?.[1] ?? null;
  const reads = [];
  for (const t of TARGETS) {
    await sleep(pauseMs);
    const nav = await retried(client, log, 'navigate', { url: t.url });
    await sleep(pauseMs);
    const picked = JSON.parse((await call(client, log, 'evaluate', { expression: pickIn(t.pick) })).text);
    await sleep(pauseMs);
    const snap = await call(client, log, 'snapshot');
    reads.push({ page: t.name, status: nav.text.split(' ')[0], picked, text_chars: snap.text.length });
  }
  await sleep(pauseMs);
  const closed = (await call(client, log, 'close_browser')).text.startsWith(`Session ${sessionId} ended`);
  const wall = Date.now() - start;
  await transport.terminateSession();
  await client.close();
  const billed = await history((s) => s.session_id === sessionId);
  return { pause_ms: pauseMs, session_id: sessionId, launched: launched.text.split('. ')[0], closed, reads, wall_ms: wall, engine: billed[0]?.engine ?? null, weight: billed[0]?.weight ?? null, thread_seconds: total(billed), calls: log };
}

// ---- 3. Two agents on one key, each in its own MCP session, each with its own named browser.
async function agent(name, url) {
  const log = [];
  const { client, transport } = await connect(`cdpfleet-case-91-${name}`);
  const launched = await call(client, log, 'launch_browser', { browser: 'chromium', headless: true, proxy: PROXY, record: false, browser_name: name });
  const sessionId = /session ([0-9a-f-]{36})/.exec(launched.text)?.[1] ?? null;
  await retried(client, log, 'navigate', { url, browser_name: name });
  const seen = JSON.parse((await call(client, log, 'evaluate', { expression: '({ url: location.href, title: document.title })', browser_name: name })).text);
  return { name, client, transport, log, mcp_session: transport.sessionId, session_id: sessionId, as_named: launched.text.includes(`as "${name}"`), seen };
}

async function named() {
  const [a, b] = await Promise.all([agent('research', TARGETS[0].url), agent('checkout', TARGETS[1].url)]);
  // Without browser_name, a tool drives "default" — which neither agent launched.
  const unnamed = await call(b.client, b.log, 'navigate', { url: TARGETS[0].url });
  const during = JSON.parse((await call(a.client, a.log, 'account')).text).live_sessions;
  const closed = {};
  for (const x of [a, b]) closed[x.name] = (await call(x.client, x.log, 'close_browser', { browser_name: x.name })).text.startsWith(`Session ${x.session_id} ended`);
  // The live count follows the router's view of the key: read it until both are gone (up to 15 s).
  let after;
  const closedAt = Date.now();
  for (let i = 0; i < 15; i++) {
    after = JSON.parse((await call(a.client, a.log, 'account')).text).live_sessions;
    if (after === 0) break;
    await sleep(1000);
  }
  const zeroAfterMs = after === 0 ? Date.now() - closedAt : null;
  for (const x of [a, b]) { await x.transport.terminateSession(); await x.client.close(); }
  const billed = {};
  for (const x of [a, b]) billed[x.name] = total(await history((s) => s.session_id === x.session_id));
  return {
    agents: [a, b].map((x) => ({ browser_name: x.name, as_named: x.as_named, session_id: x.session_id, seen: x.seen, calls: x.log })),
    distinct_mcp_sessions: new Set([a.mcp_session, b.mcp_session]).size,
    distinct_browser_sessions: new Set([a.session_id, b.session_id]).size,
    unnamed: { error: unnamed.error, text: unnamed.text.split('\n')[0] },
    live_sessions_during: during,
    closed,
    live_sessions_after: after,
    live_zero_after_ms: zeroAfterMs,
    thread_seconds: billed,
  };
}

const fns = await functions();
const fast = await browser(0);
const paced = await browser(3000);
const two = await named();
console.log(JSON.stringify({ language: 'node', functions: fns, browser: fast, browser_paced: paced, named: two, measured_at: new Date().toISOString().slice(0, 10) }, null, 2));
