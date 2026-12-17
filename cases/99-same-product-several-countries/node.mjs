// Node.js 18+, no packages. env: CDPFLEET_API_KEY
const KEY = process.env.CDPFLEET_API_KEY;
const API = 'https://cdpfleet.com';
const COUNTRIES = ['de', 'jp', 'br', 'in', 'tr'];
const PAGES = [
  { kind: 'subscription plans', tool: 'price', url: 'https://help.netflix.com/en/node/24926', selector: 'h3 + ul > li' },
  { kind: 'international retailer', tool: 'price', url: 'https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition', selector: null },
  { kind: 'software pricing', tool: 'price', url: 'https://www.jetbrains.com/idea/buy/', selector: '[data-test="product-price"]' },
  { kind: 'streaming plans (one country)', tool: 'access', url: 'https://www.hulu.com/welcome', selector: null },
];
const LIVE = { page: 'software pricing', country: 'jp' }; // the result row reproduced in a live tab
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'x-api-key': KEY, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}

// One country in one check, the way the tool page runs it: start it, then read it until it is done.
async function checkOne(page, cc) {
  const body = { url: page.url, countries: [cc], max_wait: 60, wait: 50, ...(page.selector ? { selector: page.selector } : {}) };
  let { status, json } = await call('POST', `/v1/tools/${page.tool}-check`, body);
  if (status !== 200 && status !== 202) return { country: cc, state: 'done', error: json.error || `http_${status}`, message: json.message || null };
  while (json.status === 'running') ({ json } = await call('GET', `/v1/tools/checks/${json.check_id}?wait=50`));
  const row = { ...json.results[cc] };
  delete row.call_id; // ids of our own calls, not part of what the country saw
  delete row.screenshot_url; // a link that needs no key: never publish it
  return row;
}

const pages = [];
for (const page of PAGES) { // one page, one country at a time: one browser on each site at any moment
  const results = {};
  for (const cc of COUNTRIES) {
    let row = await checkOne(page, cc);
    // A country's exit can be down for a minute (country_unavailable): wait and try again. A timeout is retried at once.
    for (let retry = 0; retry < 2 && row.error && !row.http_status; retry++) {
      if (row.error === 'country_unavailable') await sleep(30000);
      row = await checkOne(page, cc);
    }
    results[cc] = row;
  }
  pages.push({ kind: page.kind, tool: page.tool, url: page.url, selector: page.selector, results });
}

// The "Live tab" button under one result row: a remote tab on that row's final URL, in that country.
const source = pages.find((p) => p.kind === LIVE.page);
const row = source.results[LIVE.country];
const live = { page: LIVE.page, country: LIVE.country, row_price: row.price || null, row_final_url: row.final_url || null };
const open = await call('POST', '/v1/functions/livetab', { url: row.final_url || source.url, country: LIVE.country, max_duration: 180, idle_timeout: 120 });
live.open_status = open.status;
live.live_url_host = open.json.live_url ? new URL(open.json.live_url).host : null; // the link itself controls the tab: not printed
if (open.json.livetab_id) {
  let tab = {};
  for (let i = 0; i < 20; i++) {
    tab = (await call('GET', `/v1/functions/livetab/${open.json.livetab_id}`)).json;
    if (tab.title && tab.url && tab.url !== 'about:blank') break;
    await sleep(3000);
  }
  live.tab = { status: tab.status || null, url: tab.url || null, title: tab.title || null };
  live.close_status = (await call('DELETE', `/v1/functions/livetab/${open.json.livetab_id}`)).status;
}
// The row's "Code" button: the same page in the same country as one scrape call, reading the same selector.
const code = await call('POST', '/v1/functions/scrape', {
  url: source.url, country: LIVE.country, formats: ['screenshot'], extract: { title: 'title', price: source.selector }, max_wait: 60,
});
live.code = { status: code.status, http_status: code.json.status ?? null, final_url: code.json.url || null, price_text: code.json.extract?.price ?? null, title: code.json.extract?.title ?? null };

console.log(JSON.stringify({ measured_at: new Date().toISOString().slice(0, 10), countries: COUNTRIES, pages, live }, null, 2));
