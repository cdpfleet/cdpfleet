// env: CDPFLEET_API_KEY
// Once, not per language: the same guide from an AI assistant, over the hosted MCP server (`make_guide`). Records the
// call and the first lines of its answer (no file links: they are kept an hour) in once.json.
import { writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const KEY = process.env.CDPFLEET_API_KEY;
const client = new Client({ name: 'case-103', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL('https://cdpfleet.com/mcp'), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } }));
const args = {
  url: 'https://www.python.org/', name: 'Get Python for Windows',
  steps: [
    { action: 'click', selector: '#downloads > a', say: 'Open Downloads' },
    { action: 'click', selector: 'p a[href="/downloads/windows/"]', say: 'Under "Looking for Python with a different OS?", click Windows' },
    { action: 'wait', value: 1000 },
  ],
};
const at = new Date().toISOString();
const t0 = Date.now();
const r = await client.callTool({ name: 'make_guide', arguments: args }, undefined, { timeout: 5 * 60e3 });
const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
await client.close();
const lines = text.split('\n').filter((l) => !/https?:\/\/cdpfleet\.com\/v1\/tools\/runs\//.test(l) && !/^Run ID:/.test(l)); // the run id opens its files
const out = {
  at, prompt: 'Make me a step-by-step guide for getting Python for Windows from python.org: open Downloads, then the Windows link under "Looking for Python with a different OS?".',
  call: { tool: 'make_guide', args, error: Boolean(r.isError), seconds: Math.round((Date.now() - t0) / 100) / 10, links: (text.match(/https?:\/\/cdpfleet\.com\/v1\/tools\/runs\/\S+/g) || []).length, text: lines.join('\n').trim() },
};
writeFileSync(new URL('./once.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out.call, null, 2));
