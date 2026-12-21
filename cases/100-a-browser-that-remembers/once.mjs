// Run ONCE, not per language (one paid LLM run): the same private tab driven over MCP and by browser-use.
// Node.js 18+, npm install @modelcontextprotocol/sdk@1.32.2. env: CDPFLEET_API_KEY — an account with a paid plan and an
// OpenRouter key saved under Settings → LLM keys (the agent job uses the saved key; it never passes through here).
// Writes once.json next to this file; the case page shows it under "MCP and browser-use".
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { writeFileSync } from 'node:fs';

const KEY = process.env.CDPFLEET_API_KEY;
const API = 'https://cdpfleet.com';
const NAME = 'case 100 agent';
const START = 'https://httpbin.org/cookies';
const BOOK = 'https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html';
const COOKIE = `mcp-${Date.now()}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const at = () => Math.round((Date.now() - t0) / 100) / 10;
const out = { measured_at: new Date().toISOString(), mcp: [], agent: null, after: [] };

async function call(method, path, body) {
  const res = await fetch(API + path, { method, headers: { 'x-api-key': KEY, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90000) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
// Session ids and links are cut from the tool texts before they are kept.
const clean = (s) => s.replace(/https:\/\/\S*(live|view|tab)\S*/g, '<link>').replace(/session [0-9a-f-]{8,}/gi, 'session <id>');
async function mcp(log, name, args = {}) {
  const t = Date.now();
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  log.push({ tool: name, args: Object.fromEntries(Object.entries(args).filter(([k]) => k !== 'confirm')), ms: Date.now() - t, error: Boolean(r.isError), text: clean(text).slice(0, 600) });
  return text;
}

const transport = new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } });
const client = new Client({ name: 'case-100', version: '1.0.0' });
await client.connect(transport);
let tabId = null;
try {
  // 1. Over MCP: save the tab, open it, leave a cookie and a page, close it.
  await mcp(out.mcp, 'save_private_tab', { name: NAME, url: START });
  tabId = (await call('GET', '/v1/me/private-tabs')).json.tabs.find((x) => x.name === NAME).id;
  await mcp(out.mcp, 'open_private_tab', { name: NAME, headless: true, record: false });
  await mcp(out.mcp, 'navigate', { url: `https://httpbin.org/cookies/set?case100=${COOKIE}` });
  await mcp(out.mcp, 'snapshot', {});
  await mcp(out.mcp, 'navigate', { url: BOOK });
  await mcp(out.mcp, 'close_private_tab', { name: NAME });

  // 2. browser-use in the same tab, as an agent job: one run, at most $0.10 of the account's own LLM key.
  const task = `You are in a browser tab. Report the title of the page that is open now. Then open ${START} and report the value of the cookie named case100. Do not open any other site.`;
  // A tab closed a moment ago still holds its profile for a few seconds: a job started then fails at once with
  // profile_in_use, before any LLM call (nothing billed). Wait, and try again only in that case.
  out.profile_in_use_tries = 0;
  let started;
  let job;
  for (;;) {
    started = await call('POST', '/v1/me/agent-jobs', {
      sdk: 'browser-use', model: 'openrouter/anthropic/claude-haiku-5.5', private_tab_id: tabId, task,
      max_steps: 8, timeout_s: 300, max_usd: 0.1,
      output_schema: { type: 'object', properties: { first_page_title: { type: 'string' }, case100: { type: 'string' } }, required: ['first_page_title', 'case100'] },
    });
    if (started.status !== 202) break;
    for (;;) {
      job = (await call('GET', `/v1/me/agent-jobs/${started.json.job_id}`)).json;
      if (['done', 'failed', 'stopped', 'interrupted'].includes(job.status)) break;
      await sleep(3000);
    }
    if (job.error !== 'profile_in_use' || job.billed_seconds || out.profile_in_use_tries >= 3) break;
    out.profile_in_use_tries++;
    await sleep(10000);
  }
  out.agent = { start_status: started.status, task, error: started.json.error || null, message: started.json.message || null };
  if (started.status === 202) {
    const { live_url, session_id, job_id, expires_at, result, ...kept } = job;
    // The run's own record: the answer, steps, tokens and what the LLM calls cost (metered by the service).
    const line = (await call('GET', `/v1/jobs/${started.json.job_id}/results`)).json.results?.[0] || {};
    out.agent = {
      ...out.agent, ...kept, seconds: job.started_at && job.ended_at ? Math.round((Date.parse(job.ended_at) - Date.parse(job.started_at)) / 100) / 10 : null,
      answer: line.structured_output ?? line.answer ?? null, success_claim: line.success_claim ?? null, steps: line.steps ?? null,
      agent_seconds: line.duration_s ?? null, usage: line.usage ?? null, sdk_version: line.sdk_version ?? null, trace: line.trace ?? [],
    };
  }

  // 3. Over MCP again: where the tab comes back after the agent, and its cookie.
  const tab = (await call('GET', '/v1/me/private-tabs')).json.tabs.find((x) => x.id === tabId);
  out.saved_after_agent = { resume_url: tab.resume_url, driver: tab.driver?.label || null };
  for (let i = 0; i < 20; i++) {
    const text = await mcp(out.after, 'open_private_tab', { name: NAME, headless: true, record: false });
    if (!/in use|tab_in_use/i.test(text)) break;
    out.after.pop();
    await sleep(3000);
  }
  await mcp(out.after, 'navigate', { url: START });
  await mcp(out.after, 'snapshot', {});
  await mcp(out.after, 'close_private_tab', { name: NAME });
} finally {
  if (tabId) await mcp(out.after, 'delete_private_tab', { name: NAME, confirm: true }).catch((e) => out.after.push({ tool: 'delete_private_tab', error: String(e.message) }));
  await client.close();
}
out.cookie_value = COOKIE;
out.total_s = at();
writeFileSync(new URL('./once.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out, null, 2));
