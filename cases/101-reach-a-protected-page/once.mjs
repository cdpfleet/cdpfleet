// Case 101, run once (not per language): Reach a protected page on four public listing pages, one after another
// (single-threaded: one reach at a time, serial attempts), from the US, with the per-site order the tool has learned
// from its earlier runs. Writes once.json: per site the order tried, every attempt, the winner, seconds and MB.
// Cookie values and proxy tokens are not kept. env (cases/.env): CDPFLEET_DEDICATED_API_KEY (dedicated plan).
import { readFileSync, writeFileSync } from 'node:fs';

const env = readFileSync(new URL('../.env', import.meta.url), 'utf8');
const KEY = (env.match(/^CDPFLEET_DEDICATED_API_KEY=(.*)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, '');
const API = 'https://cdpfleet.com';
const H = { 'x-api-key': KEY, 'content-type': 'application/json' };
const SITES = [
  { site: 'etsy', url: 'https://www.etsy.com/search?q=desk%20lamp', expect: 'desk lamp' },
  { site: 'digikey', url: 'https://www.digikey.com/en/products/filter/chip-resistor-surface-mount/52', expect: 'Resistor' },
  { site: 'mouser', url: 'https://www.mouser.com/c/passive-components/resistors/', expect: 'Resistor' },
  { site: 'wayfair', url: 'https://www.wayfair.com/keyword.php?keyword=desk', expect: 'desk' },
];
// The walls Reach a protected page recognises, copied from the tool (runner/src/tools/reach-page.js BLOCKS, 2026-12-22):
// x = { html, text, title, status, h (response headers as text) } → { vendor, kind, signature } or null.
const ddKind = (html) => { const t = /'t'\s*:\s*'(\w+)'|"t"\s*:\s*"(\w+)"/.exec(html); return t ? (t[1] || t[2]) : null; };
const head = (x, n) => `${x.title}\n${x.text.slice(0, n)}`;
const BLOCKS = [
  { name: 'datadome_page', vendor: 'datadome', kind: (x) => ddKind(x.html), test: (x) => /captcha-delivery\.com|var dd\s*=\s*\{/.test(x.html) },
  { name: 'px_press_hold', vendor: 'perimeterx', kind: 'press_hold', test: (x) => /id="px-captcha"|Press &amp; Hold|Press & Hold/.test(x.html) },
  { name: 'px_denied', vendor: 'perimeterx', kind: 'denied', test: (x) => /_pxAppId|perimeterx|human-challenge|\/_px\d?\//i.test(x.html) && /Access to this page has been denied/i.test(head(x, 500)) },
  { name: 'px_denied_text', vendor: 'perimeterx', kind: 'denied', test: (x) => /Access to this page has been denied/i.test(head(x, 500)) && /using automation tools to browse the website/i.test(x.text.slice(0, 1500)) },
  { name: 'cf_1020', vendor: 'cloudflare', kind: '1020', test: (x) => /error code: 1020|cf-error-code">1020/.test(x.html) },
  { name: 'cf_challenge', vendor: 'cloudflare', kind: 'challenge', test: (x) => /cf-mitigated: challenge/.test(x.h) || /<title>Just a moment\.\.\.<\/title>|_cf_chl_opt/.test(x.html) },
  { name: 'cf_blocked', vendor: 'cloudflare', kind: 'blocked', test: (x) => /Attention Required! \| Cloudflare|id="cf-error-details"/.test(x.html) },
  { name: 'akamai_reference', vendor: 'akamai', kind: 'edge_deny', test: (x) => /Reference&#32;#18\.|Reference #18\./.test(x.html) && /Access Denied/i.test(head(x, 300)) },
];
function judge(x) {
  const known = BLOCKS.find((b) => b.test(x));
  if (known) return { vendor: known.vendor, kind: typeof known.kind === 'function' ? known.kind(x) : known.kind, signature: known.name };
  return (x.status ?? 200) >= 400 ? { vendor: 'unknown', kind: String(x.status), signature: 'http_status' } : null;
}

const pass = process.argv[2] || 'tonight';
const file = new URL('./once.json', import.meta.url);
let out;
try { out = JSON.parse(readFileSync(file, 'utf8')); } catch { out = { runs: [] }; }

// `node once.mjs plain`: the same four pages in a plain headless Chrome of ours (the plan's own exit, no warm-up),
// to record what a refusal looks like. One page at a time.
if (pass === 'plain') {
  const { chromium } = await import('playwright');
  out.plain = [];
  for (const s of SITES) {
    const at = new Date().toISOString();
    const t0 = Date.now();
    const res = await fetch('https://starter.cdpfleet.com/chrome/session', { method: 'POST', headers: H, body: JSON.stringify({ headless: 'new' }) });
    const browser = await chromium.connect((await res.json()).wsUrl, { headers: { 'x-api-key': KEY } });
    try {
      const page = await (await browser.newContext()).newPage();
      const r = await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null);
      await page.waitForTimeout(8000);
      const html = await page.content().catch(() => '');
      const text = await page.locator('body').innerText().catch(() => '');
      // The block page named the way Reach a protected page names it (the tool's signatures, copied below).
      const h = r ? Object.entries(await r.allHeaders()).map(([k, v]) => `${k}: ${v}`).join('\n') : '';
      const block = judge({ html, text, title: await page.title(), status: r?.status() ?? null, h });
      out.plain.push({ site: s.site, url: s.url, at, http_status: r?.status() ?? null, title: (await page.title()).slice(0, 120), text_chars: text.length, block, seconds: Math.round((Date.now() - t0) / 1000) });
    } finally { await browser.close(); }
    writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
    console.log(JSON.stringify(out.plain.at(-1)));
  }
  process.exit(0);
}

// `node once.mjs mcp`: the same tool from an AI assistant, over the hosted MCP server: reach_page, then
// page_tool_status while it runs. Records the tool calls and the first lines of their answers.
if (pass === 'mcp') {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const client = new Client({ name: 'case-101', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } }));
  const s = SITES.find((x) => x.site === 'digikey');
  out.mcp = { at: new Date().toISOString(), prompt: `Get a real browser to ${s.url} from the US, try up to 5 setups, and tell me which one got through and on which attempt.`, calls: [] };
  const call = async (name, args) => {
    const t = Date.now();
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 15 * 60e3 });
    const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    // No cookie values, proxy tokens or file links in the record: the summary and the attempt lines only.
    out.mcp.calls.push({ tool: name, args, error: Boolean(r.isError), seconds: Math.round((Date.now() - t) / 1000), text: text.split('\n\nScreenshot')[0].trim() });
    return text;
  };
  let text = await call('reach_page', { url: s.url, country: 'us', max_attempts: 5 });
  for (let i = 0; i < 20; i++) {
    const id = /run_id[^\w]*([\w-]{8,})/.exec(text)?.[1];
    if (!id || !/still running|running/i.test(text.slice(0, 300))) break;
    text = await call('page_tool_status', { run_id: id });
  }
  await client.close();
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out.mcp.calls.map((c) => [c.tool, c.seconds, c.text.slice(0, 300)])));
  process.exit(0);
}

for (const s of SITES) {
  const at = new Date().toISOString();
  const t0 = Date.now();
  let r = await (await fetch(`${API}/v1/tools/reach-page`, { method: 'POST', headers: H, body: JSON.stringify({ url: s.url, country: 'us', max_attempts: 8, expect: { text: s.expect } }) })).json();
  while (r.status === 'running' || r.status === 'queued') {
    r = await (await fetch(`${API}/v1/tools/runs/${r.run_id}?wait=50`, { headers: H })).json();
  }
  const x = r.result || {};
  const run = {
    pass, site: s.site, url: s.url, at, status: r.status, error: x.error || r.error || null,
    ok: x.ok ?? false, stopped: x.stopped ?? null, order: x.order || [], learned: x.learned ?? null,
    attempts: x.attempts || [], winner: x.strategy_used?.recipe || null, engine: x.strategy_used?.engine || null,
    entry: x.strategy_used?.entry || null, http_status: x.http_status ?? null, title: x.title ?? null,
    cookies: x.cookies?.cookies?.length ?? null, resi_mb: x.resi_mb ?? null, seconds: x.seconds ?? Math.round((Date.now() - t0) / 1000),
  };
  out.runs.push(run);
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify({ site: run.site, ok: run.ok, winner: run.winner, n: run.attempts.length, s: run.seconds, mb: run.resi_mb, learned: run.learned, err: run.error }));
}
