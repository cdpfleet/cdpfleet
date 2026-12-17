// npm install playwright@1.60.0
// env: CDPFLEET_API_KEY
// Four public pages, one after another: the Find the hidden API tool says which response holds a value; then the page
// is rendered in a cloud Chrome (time and bytes until that data arrived), and the public endpoint meant for the data
// is called directly with plain HTTP (time and bytes of one compressed answer).
import https from 'node:https';
import zlib from 'node:zlib';
import { chromium } from 'playwright';

const KEY = process.env.CDPFLEET_API_KEY;
const UA = 'cdpfleet-cases/1.0 (https://cdpfleet.com/docs/cases)'; // Wikimedia asks API clients to say who they are
const PAGES = [
  {
    kind: 'infinite-scroll sandbox', url: 'https://quotes.toscrape.com/scroll', find: 'Einstein',
    endpoint: /quotes\.toscrape\.com\/api\/quotes\?page=1/, path: /\.author\.name$/,
    direct: () => 'https://quotes.toscrape.com/api/quotes?page=1',
    value: (j) => j.quotes[0].author.name,
  },
  {
    kind: 'site search', url: 'https://hn.algolia.com/?q=playwright', find: 'playwright',
    endpoint: /algolia(net)?\.(com|net)\/1\/indexes\/[^/]+\/query/, path: /^\$\.hits\[0\]\.title$/,
    // The page asks Algolia with a search key it ships; Hacker News Search publishes its own API for this.
    direct: () => 'https://hn.algolia.com/api/v1/search?query=playwright',
    value: (j) => j.hits[0].title,
    values: (j) => j.hits.map((h) => h.title),
  },
  {
    kind: 'stats dashboard', url: 'https://pageviews.wmcloud.org/?project=en.wikipedia.org&pages=Web_scraping&range=latest-30', find: 'Web scraping',
    endpoint: /pageviews\.wmcloud\.org\/api\/metrics\/pageviews\//, path: /^\$\.pages\[0\]\.title$/,
    // The same days from the Wikimedia REST API, which is documented for direct use.
    direct: (seen) => {
      const q = new URL(seen).searchParams;
      const d = (s) => s.replaceAll('-', '');
      return `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/Web_scraping/daily/${d(q.get('start'))}/${d(q.get('end'))}`;
    },
    value: (j) => (j.pages ? j.pages[0].total : j.items.reduce((s, i) => s + i.views, 0)),
    own: true, // also try the page's own endpoint without the page
  },
  {
    kind: 'encyclopedia article', url: 'https://en.wikipedia.org/wiki/Web_scraping', find: 'Web scraping',
    endpoint: null, // the article arrives as HTML
    direct: () => 'https://en.wikipedia.org/api/rest_v1/page/summary/Web_scraping',
    value: (j) => j.title,
  },
];

// One Toolbox run: POST /v1/tools/hidden-api, waiting up to 55 s for the answer.
async function findHiddenApi(page) {
  const t0 = performance.now();
  const res = await fetch('https://cdpfleet.com/v1/tools/hidden-api', {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ url: page.url, find: page.find, wait_for: 4000 }), // 4 s after the load: search boxes ask late
  });
  const run = await res.json();
  if (res.status !== 200) throw new Error(`hidden-api ${res.status} ${JSON.stringify(run)}`);
  const r = run.result;
  if (!r || r.error || !r.requests) throw new Error(`hidden-api run ${run.run_id}: ${JSON.stringify(r).slice(0, 300)}`);
  // Where the value is: the path we read below if the tool lists it (a value can be in several fields).
  const hits = page.endpoint ? (r.found || []).filter((f) => f.source === 'request' && page.endpoint.test(f.url)) : [];
  const hit = hits.find((f) => page.path.test(f.path)) || hits[0];
  const req = hit && r.requests.find((q) => q.url === hit.url);
  return {
    ms: Math.round(performance.now() - t0), status: r.http_status, json_requests: r.json_requests, embedded: r.embedded.length,
    found: (r.found || []).length, endpoint: hit ? hit.url.split('?')[0] : null, endpoint_url: hit ? hit.url : null,
    path: hit ? hit.path : null, endpoint_bytes: req ? req.bytes : null,
    page_value: req ? page.value(req.json) : null, page_values: req && page.values ? page.values(req.json) : null,
  };
}

// The page in a fresh context: time until the data response finished (the HTML for the article) and the load event,
// and the response bodies downloaded until both happened, as sent over the network (compressed).
async function render(browser, page) {
  const context = await browser.newContext();
  const tab = await context.newPage();
  let bodies = 0;
  let requests = 0;
  let dataMs = null;
  const t0 = performance.now();
  let resolveData;
  const data = new Promise((r) => { resolveData = r; });
  tab.on('requestfinished', async (req) => {
    const isData = page.endpoint ? page.endpoint.test(req.url()) : req.resourceType() === 'document';
    if (isData && dataMs === null) { dataMs = Math.round(performance.now() - t0); resolveData(); }
    const s = await req.sizes().catch(() => null);
    if (s) { bodies += s.responseBodySize; requests += 1; }
  });
  await tab.goto(page.url, { waitUntil: 'load', timeout: 45000 });
  const loadMs = Math.round(performance.now() - t0);
  await Promise.race([data, new Promise((r) => setTimeout(r, 20000))]);
  const doneMs = Math.round(performance.now() - t0);
  await new Promise((r) => setTimeout(r, 500)); // let the last sizes() calls land
  const out = { load_ms: loadMs, data_ms: dataMs, done_ms: doneMs, requests, body_bytes: bodies };
  await context.close();
  return out;
}

// Plain HTTPS GET, gzip asked for, nothing decompressed until the bytes are counted.
function get(url) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    const req = https.get(url, { headers: { 'user-agent': UA, 'accept-encoding': 'gzip', accept: 'application/json' }, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        const body = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(raw) : raw;
        resolve({ status: res.statusCode, ms: Math.round(performance.now() - t0), bytes: raw.length, encoding: res.headers['content-encoding'] || 'none', body: body.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('timeout')));
  });
}

const launch = await fetch('https://starter.cdpfleet.com/chrome/session', {
  method: 'POST',
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ headless: 'new' }),
});
if (!launch.ok) throw new Error(`launch ${launch.status} ${await launch.text()}`);
const { wsUrl } = await launch.json();
const browser = await chromium.connect(wsUrl, { headers: { 'x-api-key': KEY } });
const pages = [];
try {
  for (const page of PAGES) {
    const tool = await findHiddenApi(page);
    const rendered = await render(browser, page);
    const d = await get(page.direct(tool.endpoint_url));
    const j = JSON.parse(d.body);
    const out = {
      kind: page.kind, url: page.url, find: page.find, tool, rendered,
      direct: { url: page.direct(tool.endpoint_url), status: d.status, ms: d.ms, bytes: d.bytes, encoding: d.encoding, value: page.value(j), values: page.values ? page.values(j) : null },
    };
    if (page.own) {
      const o = await get(tool.endpoint_url);
      let error = null;
      try { error = JSON.parse(o.body).error?.code ?? null; } catch { /* not JSON */ }
      out.own_endpoint = { status: o.status, error };
    }
    // Published without the endpoint's query (Hacker News Search's carries the site's search key), except the
    // dashboard's, which the direct call is built from.
    if (!page.own) delete out.tool.endpoint_url;
    pages.push(out);
  }
  console.log(JSON.stringify({ measured_at: new Date().toISOString().slice(0, 10), browser: `chrome ${browser.version()}`, pages }, null, 2));
} finally {
  await browser.close();
}
