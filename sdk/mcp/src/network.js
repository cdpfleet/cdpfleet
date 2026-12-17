// The network tools (cdpfleet.com/docs/functions/page-tools#har and on): HAR capture, HAR comparison, Request to cURL,
// WebSocket inspector and Technology detector — their MCP tools and how each answer reads as text. Registered by tools.js.

export const NET_NAMES = {
  capture_har: 'Record a page load as HAR',
  compare_har: 'Compare two page loads',
  request_to_code: 'Turn a request into code',
  inspect_websockets: 'Inspect WebSockets',
  detect_technologies: 'Detect technologies',
};

const list = (items, f, none = '- none') => items.map((x) => `- ${f(x)}`).join('\n') || none;
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const refused = (r, head) => `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}).`;
const REDACTED = (r) => (r.redacted === false ? 'Credentials were kept, as asked.' : 'Credentials (authorization, cookies, API keys, secret parameters and fields) read REDACTED.');
const totals = (t) => `${t.requests} requests, ${kb(t.transfer)} over the network, ${t.hosts} hosts (${t.third_party} requests to other sites), ${t.failed} failed or errors${t.on_load > 0 ? `, load event at ${t.on_load} ms` : ''}`;
const compareText = (c) => `${c.a.label}: ${totals(c.a)}\n${c.b.label}: ${totals(c.b)}\n${c.matched} requests in both (${c.same} the same, ${c.changed_total} changed), ${c.added_total} only in ${c.b.label}, ${c.removed_total} only in ${c.a.label}.\n\nChanged:\n${list(c.changed.slice(0, 40), (x) => `${x.key}: ${x.why.join(', ')}; status ${x.status.join(' → ')}, ${x.transfer.map(kb).join(' → ')}`)}\n\nOnly in ${c.b.label}:\n${list(c.added.slice(0, 40), (x) => `${x.method} ${x.url} (${x.type}, ${x.status}, ${kb(x.transfer)})`)}\n\nOnly in ${c.a.label}:\n${list(c.removed.slice(0, 40), (x) => `${x.method} ${x.url} (${x.type}, ${x.status}, ${kb(x.transfer)})`)}${c.slower.length ? `\n\nSlower in ${c.b.label}:\n${list(c.slower.slice(0, 10), (x) => `${x.key}: ${x.time.join(' → ')} ms`)}` : ''}${c.hosts.only_b.length ? `\nHosts only in ${c.b.label}: ${c.hosts.only_b.join(', ')}` : ''}${c.hosts.only_a.length ? `\nHosts only in ${c.a.label}: ${c.hosts.only_a.join(', ')}` : ''}`;
const sideText = (x) => `${x.frames} frames, ${kb(x.bytes)}${x.frames ? `, ${x.per_second}/s, ${x.min}–${x.max} bytes (${Object.entries(x.formats).map(([k, n]) => `${n} ${k}`).join(', ')})` : ''}`;

const TEXT = {
  har: (r, head) => `${head(r)}\n${totals(r.totals)}. ${REDACTED(r)}${r.files?.page ? `\nHAR 1.2 file (kept an hour): ${r.files.page.url}` : ''}${r.dropped ? `\n${r.dropped} more requests not kept (plan limit).` : ''}\n\nSlowest:\n${list([...r.entries].sort((a, b) => b.time - a.time).slice(0, 15), (e) => `${e.time} ms ${e.method} ${e.url} (${e.type}, ${e.failed || e.status}, ${kb(e.transfer)}; wait ${e.timings.wait} ms)`)}\n\nBiggest:\n${list([...r.entries].sort((a, b) => b.transfer - a.transfer).slice(0, 10), (e) => `${kb(e.transfer)} ${e.url}`)}${r.totals.failed ? `\n\nFailed or errors:\n${list(r.entries.filter((e) => e.failed || e.status >= 400).slice(0, 20), (e) => `${e.failed || e.status} ${e.method} ${e.url}`)}` : ''}`,
  'har-compare': (r) => compareText(r),
  'request-curl': (r, head) => `${r.source === 'page' ? `${head(r)}\n` : ''}${r.picked_total} requests matched (${r.picked_by}); ${REDACTED(r)}\n\n${r.code.map((c) => `## ${c.method} ${c.url}\n${c.curl}\n\n# Python\n${c.python}`).join('\n\n') || 'No request matched; give pick (part of an address or a request number).'}${r.requests.length > r.code.length ? `\n\nAll requests:\n${list(r.requests.slice(0, 80), (q) => `#${q.n} ${q.method} ${q.url} (${q.type || ''} ${q.status ?? ''})`)}` : ''}`,
  websockets: (r, head) => `${head(r)}\n${r.sockets.length} WebSockets, listened to for ${r.listened_s} s after the load.${r.sockets.length ? '' : ' Some pages open one only after a click, a sign-in or from a worker, which isn\'t seen.'}\n\n${r.sockets.map((s) => `## ${s.url}\n${s.status ? `HTTP ${s.status}` : 'no handshake answer'}${s.protocol ? `, subprotocol ${s.protocol}` : ''}, ${s.open_at_end ? 'open at the end' : `closed after ${s.closed_ms} ms`}\nSent: ${sideText(s.sent)}\nReceived: ${sideText(s.received)}${s.protocols.length ? `\nLooks like: ${s.protocols.map((p) => `${p.name} (${p.evidence})`).join('; ')}` : ''}${s.kinds.length ? `\nKinds: ${s.kinds.slice(0, 12).map((k) => `${k.kind} ×${k.count}`).join(', ')}` : ''}\nFirst messages:\n${list(s.first.slice(0, 12), (m) => `${m.at_ms} ms ${m.dir === 'sent' ? '↑' : '↓'} ${m.format} ${m.size} B: ${m.preview}`)}`).join('\n\n')}`,
  'tech-detect': (r, head) => `${head(r)}\n${r.technologies.length} technologies, each with what it was seen in (observations from one visit, not verdicts):\n${Object.entries(r.categories).filter(([c]) => r.technologies.some((t) => t.cat === c)).map(([c, label]) => `\n## ${label}\n${list(r.technologies.filter((t) => t.cat === c), (t) => `${t.name}${t.version ? ` ${t.version}` : ''}: ${t.evidence.map((e) => `${e.kind} ${e.detail}`).join('; ')}`)}`).join('\n')}\n\nThe page talks to ${r.third_party_hosts} other hosts; tracker_check says who they are.`,
};

// → the text of an answer, or null for another tool.
export const netToolText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? refused(r, head) : TEXT[id](r, head));
// HAR comparison of two loads: two results and a summary.
export function netToolVariants(v) {
  if (v.tool !== 'har-compare') return null;
  const failed = v.order.filter((k) => v.results[k].state === 'done' && (v.results[k].error || v.results[k].access)).map((k) => `${v.results[k].label}: ${v.results[k].error ? `failed — ${v.results[k].message || v.results[k].error}` : `the site didn't show its page (${v.results[k].access.verdict_text})`}`);
  const files = v.order.filter((k) => v.results[k].files?.page).map((k) => `HAR of ${v.results[k].label} (kept an hour): ${v.results[k].files.page.url}`);
  return [failed.join('\n'), v.summary ? compareText(v.summary) : v.order.map((k) => `${v.results[k].label}: ${v.results[k].state}`).join('\n'), files.join('\n')].filter(Boolean).join('\n\n');
}

export function registerNetwork({ server, z, tool, pageInput, run }) {
  const page = ({ url, country, max_wait: maxWait, browser }) => ({ url, country, max_wait: maxWait, browser });
  const redact = z.boolean().optional().describe('Take credentials out (default true): authorization, cookies, API keys, secret parameters and fields read REDACTED');
  const har = {
    bodies: z.boolean().optional().describe('Keep the text of the answers in the HAR (default false)'),
    scroll: z.boolean().optional().describe('Scroll down the page first (default false)'),
    redact,
  };
  const add = (name, id, description, extra = {}, input = pageInput) => server.registerTool(name, { description, inputSchema: { ...input, ...extra } }, tool(async (a) => {
    const own = Object.fromEntries(Object.keys(extra).map((k) => [k, a[k]]));
    return run(id, { ...(a.url ? page(a) : {}), ...own });
  }));
  add('capture_har', 'har', 'Record one page load in a real browser as a HAR 1.2 file: every request with headers, status, size and timings (DNS, connect, wait, download). Returns the link to the file (kept an hour), totals, the slowest, biggest and failed requests. Credentials are taken out by default.', har);
  add('compare_har', 'har-compare', 'Compare two page loads: the page and compare_to (staging and live), two countries, or two browsers; or two HAR files (har_a, har_b) without a url. Requests added, removed and changed (status, size), slower ones, totals by type and hosts only one side uses.', {
    compare_to: z.string().url().optional().describe('A second address'),
    countries: z.array(z.string().length(2)).length(2).optional().describe('Two country codes'),
    browsers: z.array(z.string().max(20)).length(2).optional().describe('Two browsers (paid plans)'),
    har_a: z.any().optional().describe('Instead of url: the first HAR file (its JSON)'),
    har_b: z.any().optional().describe('Instead of url: the second HAR file'),
    redact,
  }, { ...pageInput, url: pageInput.url.optional() });
  add('request_to_code', 'request-curl', 'A request a page makes as curl, fetch, Python requests and Playwright code with the exact headers and body the browser sent. By default the page\'s XHR/fetch API calls; pick chooses by part of the address. Or give entry (a HAR entry) or har (a HAR file) instead of url. Credentials are taken out by default.', {
    pick: z.union([z.string().max(500), z.number().int().min(0)]).optional().describe('Part of the address of the requests, or a request number'),
    entry: z.any().optional().describe('Instead of url: one HAR entry, or its request {method, url, headers, postData}'),
    har: z.any().optional().describe('Instead of url: a HAR file to choose from with pick'),
    redact,
  }, { ...pageInput, url: pageInput.url.optional() });
  add('inspect_websockets', 'websockets', 'The WebSockets a page opens, listened to while it loads and for a while after: handshake, frames each way, rate, sizes, JSON/text/binary, the protocol it looks like (Socket.IO, GraphQL, STOMP, SignalR…) and the first messages, cut short. Chromium-based browsers only (Chrome by default); not Firefox, Camoufox or WebKit.', {
    listen: z.number().int().min(0).max(60).optional().describe('Seconds to listen after the load (default 15; 15 at most on the free plan)'),
    first: z.number().int().min(0).max(50).optional().describe('First messages shown each way (default 10)'),
    redact,
  });
  add('detect_technologies', 'tech-detect', 'What a site is built with: CMS and shop system, frameworks and JavaScript libraries with versions where they show, analytics, tag managers, ads, CDN, hosting and web server, each with the header, cookie name, global, address or tag it was seen in. Observations, not verdicts.', {
    focus: z.enum(['all', 'libraries']).optional().describe('libraries: only care about the JavaScript dependencies (the answer is the same)'),
  });
}
