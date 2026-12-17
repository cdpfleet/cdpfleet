// npm install playwright@1.60.0
// env: CDPFLEET_API_KEY
// Five public pages, one after another in one browser: each loaded with everything, again with everything (how much a
// page changes by itself), then once per category blocked — the categories and rules of the What can be blocked tool.
import { chromium } from 'playwright';

const KEY = process.env.CDPFLEET_API_KEY;
const PAGES = [
  ['news front page', 'https://www.theguardian.com/international'],
  ['docs page', 'https://developer.mozilla.org/en-US/docs/Web/HTML'],
  ['Wikipedia article', 'https://en.wikipedia.org/wiki/Web_scraping'],
  ['shop category page', 'https://www.ikea.com/us/en/cat/chairs-fu002/'],
  ['scraping sandbox', 'https://books.toscrape.com/'],
];
// The tool's "trackers" hosts (analytics, ads, tag managers); a host matches itself and its subdomains.
const TRACKERS = ['google-analytics.com', 'analytics.google.com', 'googletagmanager.com', 'doubleclick.net', 'googlesyndication.com',
  'googleadservices.com', 'adservice.google.com', 'facebook.net', 'connect.facebook.net', 'hotjar.com', 'clarity.ms', 'segment.io',
  'segment.com', 'mixpanel.com', 'amplitude.com', 'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com', 'adnxs.com',
  'amazon-adsystem.com', 'scorecardresearch.com', 'quantserve.com', 'bat.bing.com', 'ads-twitter.com', 'ads.linkedin.com',
  'snap.licdn.com', 'analytics.tiktok.com', 'ct.pinterest.com', 'tealiumiq.com', 'adobedtm.com', 'newrelic.com', 'nr-data.net',
  'fullstory.com', 'mouseflow.com', 'chartbeat.com', 'heapanalytics.com', 'yieldmo.com', 'pubmatic.com', 'rubiconproject.com',
  'openx.net', 'casalemedia.com', 'adsrvr.org'];
const isTracker = (url) => {
  const host = new URL(url).hostname;
  return TRACKERS.some((h) => host === h || host.endsWith(`.${h}`));
};
// Which category a request belongs to; a request can be in two (a tracker's image).
const CATEGORIES = {
  images: (req) => req.resourceType() === 'image',
  fonts: (req) => req.resourceType() === 'font',
  media: (req) => req.resourceType() === 'media',
  trackers: (req) => isTracker(req.url()),
  stylesheets: (req) => req.resourceType() === 'stylesheet',
};
// The share of pixels whose colour moved by more than 48 (sum over R, G, B): the tool's measure, run in the browser.
async function DIFF([a, b]) {
  const pixels = async (b64) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
    g.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
  };
  const x = await pixels(a), y = await pixels(b);
  const w = Math.min(x.w, y.w), h = Math.min(x.h, y.h), total = Math.max(x.w, y.w) * Math.max(x.h, y.h);
  let changed = total - w * h;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = (r * x.w + c) * 4, j = (r * y.w + c) * 4;
    if (Math.abs(x.d[i] - y.d[j]) + Math.abs(x.d[i + 1] - y.d[j + 1]) + Math.abs(x.d[i + 2] - y.d[j + 2]) > 48) changed++;
  }
  return changed / total;
}
const verdict = (d) => (d < 0.01 ? 'same' : d < 0.05 ? 'small changes' : 'changes the page');

const res = await fetch('https://starter.cdpfleet.com/chrome/session', {
  method: 'POST',
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ headless: 'new' }),
});
if (!res.ok) throw new Error(`launch: ${res.status} ${await res.text()}`);
const { wsUrl } = await res.json();
const browser = await chromium.connect(wsUrl, { headers: { 'x-api-key': KEY } });

// One load in a fresh context (empty cache): every byte on the wire, by category, and a screenshot.
async function load(url, block) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  // Every load goes through the same handler, so the blocked and unblocked loads differ only in what is aborted.
  await context.route('**/*', (route) => (block && CATEGORIES[block](route.request()) ? route.abort() : route.continue()));
  const page = await context.newPage();
  const seen = { requests: 0, bytes: 0, blocked: 0, by: Object.fromEntries(Object.keys(CATEGORIES).map((k) => [k, { requests: 0, bytes: 0 }])) };
  const sizes = [];
  const count = (req) => sizes.push(req.sizes().then((s) => {
    const n = s.requestHeadersSize + s.requestBodySize + s.responseHeadersSize + s.responseBodySize;
    seen.requests++;
    seen.bytes += n;
    for (const [k, test] of Object.entries(CATEGORIES)) if (test(req)) { seen.by[k].requests++; seen.by[k].bytes += n; }
  }).catch(() => {}));
  page.on('requestfinished', count);
  page.on('requestfailed', () => { seen.blocked++; });
  const answer = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  // DOM ready, then the same fixed 5 s for every load ('load' can wait forever on a blocked video).
  await page.waitForTimeout(5000);
  const shot = (await page.screenshot()).toString('base64');
  const title = await page.title();
  page.off('requestfinished', count);
  await Promise.all(sizes);
  await context.close();
  return { status: answer?.status() ?? null, title, shot, ...seen };
}

try {
  const scratch = await (await browser.newContext()).newPage(); // where the screenshots are compared
  const diff = (a, b) => scratch.evaluate(DIFF, [a, b]).then((d) => Math.round(d * 10000) / 10000);
  const pages = [];
  for (const [kind, url] of PAGES) {
    const all = await load(url, null);
    const again = await load(url, null);
    const out = {
      kind, url, status: all.status, title: all.title, requests: all.requests, bytes: all.bytes, by_category: all.by,
      again: { bytes: again.bytes, diff: await diff(all.shot, again.shot) },
      blocked: {},
    };
    for (const k of Object.keys(CATEGORIES)) {
      const v = await load(url, k);
      const d = await diff(all.shot, v.shot);
      out.blocked[k] = { requests: v.requests, failed: v.blocked, bytes: v.bytes, saved_bytes: all.bytes - v.bytes, saved_ratio: Math.round((1 - v.bytes / all.bytes) * 1000) / 1000, diff: d, verdict: verdict(d) };
    }
    pages.push(out);
  }
  console.log(JSON.stringify({ measured_at: new Date().toISOString().slice(0, 10), browser: `chrome ${browser.version()}`, viewport: '1366x900', pages }, null, 2));
} finally {
  await browser.close();
}
