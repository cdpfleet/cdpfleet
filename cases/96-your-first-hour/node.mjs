// Node.js 18+ with playwright@1.60.0. env: CDPFLEET_DEDICATED_API_KEY
// The three snippets a newcomer copies in their first hour, as published, timed:
//   1. /docs/start "From code": launch a browser, connect, open a page, print its title, close.
//   2. /docs/functions/screenshot: a full-page screenshot through the Functions API.
//   3. /docs/functions/scrape: a page as Markdown + links, with two CSS selectors extracted to JSON.
// The only change from the published code: the key comes from CDPFLEET_DEDICATED_API_KEY (our measuring
// account) instead of CDPFLEET_API_KEY, and each call is timed.
import { chromium } from 'playwright';

const KEY = process.env.CDPFLEET_DEDICATED_API_KEY;
const ms = (t0) => Math.round(performance.now() - t0);
const t = {};
const out = { measured_at: new Date().toISOString(), language: 'node' };

// 1. /docs/start — launch, connect, open, title, close
let t0 = performance.now();
const res = await fetch('https://starter.cdpfleet.com/chromium/session', {
  method: 'POST',
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: JSON.stringify({
    headless: 'new',
  }),
});
if (!res.ok) throw new Error(`launch failed: ${res.status} ${await res.text()}`);
const { wsUrl } = await res.json();
t.launch_ms = ms(t0);

t0 = performance.now();
const browser = await chromium.connect(wsUrl, { headers: { 'x-api-key': KEY } });
t.connect_ms = ms(t0);
t0 = performance.now();
const page = await browser.newPage();
await page.goto('https://example.com');
t.goto_ms = ms(t0);
out.title = await page.title();
t0 = performance.now();
await browser.close(); // ends the session and stops billing
t.close_ms = ms(t0);
t.first_page_ms = t.launch_ms + t.connect_ms + t.goto_ms + t.close_ms;

// 2. /docs/functions/screenshot
t0 = performance.now();
const shot = await fetch('https://cdpfleet.com/v1/functions/screenshot', {
  method: 'POST',
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: JSON.stringify({
    url: 'https://example.com/',
    country: 'de',
    full_page: true,
  }),
  signal: AbortSignal.timeout(30000),
});
if (!shot.ok) throw new Error(`${shot.status} ${await shot.text()}`);
const bytes = Buffer.from(await shot.arrayBuffer());
t.screenshot_ms = ms(t0);
out.screenshot = { status: shot.status, content_type: shot.headers.get('content-type'), bytes: bytes.length, png: bytes.subarray(1, 4).toString() === 'PNG' };

// 3. /docs/functions/scrape
t0 = performance.now();
const scrape = await fetch('https://cdpfleet.com/v1/functions/scrape', {
  method: 'POST',
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: JSON.stringify({
    url: 'https://books.toscrape.com/',
    formats: ['markdown', 'links'],
    extract: {
      title: 'h1',
      prices: { selector: '.price_color', all: true },
    },
  }),
  signal: AbortSignal.timeout(30000),
});
if (!scrape.ok) throw new Error(`${scrape.status} ${await scrape.text()}`);
const data = await scrape.json();
t.scrape_ms = ms(t0);
out.scrape = {
  status: scrape.status,
  title: data.extract?.title,
  prices: data.extract?.prices?.length ?? 0,
  first_price: data.extract?.prices?.[0] ?? null,
  markdown_chars: data.markdown?.length ?? 0,
  links: data.links?.length ?? 0,
};

t.total_ms = t.first_page_ms + t.screenshot_ms + t.scrape_ms;
out.timings = t;
console.log(JSON.stringify(out, null, 2));
