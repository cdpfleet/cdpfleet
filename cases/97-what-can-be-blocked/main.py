# pip install playwright==1.60.0 requests
# env: CDPFLEET_API_KEY
# Five public pages, one after another in one browser: each loaded with everything, again with everything (how much a
# page changes by itself), then once per category blocked — the categories and rules of the What can be blocked tool.
import base64
import datetime
import json
import os
from urllib.parse import urlparse

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_API_KEY"]
PAGES = [
    ("news front page", "https://www.theguardian.com/international"),
    ("docs page", "https://developer.mozilla.org/en-US/docs/Web/HTML"),
    ("Wikipedia article", "https://en.wikipedia.org/wiki/Web_scraping"),
    ("shop category page", "https://www.ikea.com/us/en/cat/chairs-fu002/"),
    ("scraping sandbox", "https://books.toscrape.com/"),
]
# The tool's "trackers" hosts (analytics, ads, tag managers); a host matches itself and its subdomains.
TRACKERS = ["google-analytics.com", "analytics.google.com", "googletagmanager.com", "doubleclick.net", "googlesyndication.com",
            "googleadservices.com", "adservice.google.com", "facebook.net", "connect.facebook.net", "hotjar.com", "clarity.ms", "segment.io",
            "segment.com", "mixpanel.com", "amplitude.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "adnxs.com",
            "amazon-adsystem.com", "scorecardresearch.com", "quantserve.com", "bat.bing.com", "ads-twitter.com", "ads.linkedin.com",
            "snap.licdn.com", "analytics.tiktok.com", "ct.pinterest.com", "tealiumiq.com", "adobedtm.com", "newrelic.com", "nr-data.net",
            "fullstory.com", "mouseflow.com", "chartbeat.com", "heapanalytics.com", "yieldmo.com", "pubmatic.com", "rubiconproject.com",
            "openx.net", "casalemedia.com", "adsrvr.org"]


def is_tracker(url):
    host = urlparse(url).hostname or ""
    return any(host == h or host.endswith("." + h) for h in TRACKERS)


# Which category a request belongs to; a request can be in two (a tracker's image).
CATEGORIES = {
    "images": lambda req: req.resource_type == "image",
    "fonts": lambda req: req.resource_type == "font",
    "media": lambda req: req.resource_type == "media",
    "trackers": lambda req: is_tracker(req.url),
    "stylesheets": lambda req: req.resource_type == "stylesheet",
}
# The share of pixels whose colour moved by more than 48 (sum over R, G, B): the tool's measure, run in the browser.
DIFF = """async ([a, b]) => {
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
}"""


def verdict(d):
    return "same" if d < 0.01 else "small changes" if d < 0.05 else "changes the page"


def load(browser, url, block):
    """One load in a fresh context (empty cache): every byte on the wire, by category, and a screenshot."""
    context = browser.new_context(viewport={"width": 1366, "height": 900})
    # Every load goes through the same handler, so the blocked and unblocked loads differ only in what is aborted.
    context.route("**/*", lambda route: route.abort() if block and CATEGORIES[block](route.request) else route.continue_())
    page = context.new_page()
    seen = {"requests": 0, "bytes": 0, "blocked": 0, "by": {k: {"requests": 0, "bytes": 0} for k in CATEGORIES}}

    def finished(req):
        try:
            s = req.sizes()
        except Exception:
            return
        n = s["requestHeadersSize"] + s["requestBodySize"] + s["responseHeadersSize"] + s["responseBodySize"]
        seen["requests"] += 1
        seen["bytes"] += n
        for k, test in CATEGORIES.items():
            if test(req):
                seen["by"][k]["requests"] += 1
                seen["by"][k]["bytes"] += n

    page.on("requestfinished", finished)
    page.on("requestfailed", lambda req: seen.__setitem__("blocked", seen["blocked"] + 1))
    answer = page.goto(url, wait_until="domcontentloaded", timeout=60000)
    # DOM ready, then the same fixed 5 s for every load ('load' can wait forever on a blocked video).
    page.wait_for_timeout(5000)
    shot = base64.b64encode(page.screenshot()).decode()
    title = page.title()
    page.remove_listener("requestfinished", finished)
    context.close()
    return {"status": answer.status if answer else None, "title": title, "shot": shot, **seen}


res = requests.post("https://starter.cdpfleet.com/chrome/session", headers={"x-api-key": KEY}, json={"headless": "new"}, timeout=60)
res.raise_for_status()

with sync_playwright() as p:
    browser = p.chromium.connect(res.json()["wsUrl"], headers={"x-api-key": KEY})
    try:
        scratch = browser.new_context().new_page()  # where the screenshots are compared

        def diff(a, b):
            return round(scratch.evaluate(DIFF, [a, b]), 4)

        pages = []
        for kind, url in PAGES:
            full = load(browser, url, None)
            again = load(browser, url, None)
            out = {"kind": kind, "url": url, "status": full["status"], "title": full["title"], "requests": full["requests"],
                   "bytes": full["bytes"], "by_category": full["by"],
                   "again": {"bytes": again["bytes"], "diff": diff(full["shot"], again["shot"])}, "blocked": {}}
            for k in CATEGORIES:
                v = load(browser, url, k)
                d = diff(full["shot"], v["shot"])
                out["blocked"][k] = {"requests": v["requests"], "failed": v["blocked"], "bytes": v["bytes"],
                                     "saved_bytes": full["bytes"] - v["bytes"],
                                     "saved_ratio": round(1 - v["bytes"] / full["bytes"], 3), "diff": d, "verdict": verdict(d)}
            pages.append(out)
        print(json.dumps({"measured_at": datetime.datetime.now(datetime.timezone.utc).date().isoformat(), "browser": f"chrome {browser.version}",
                          "viewport": "1366x900", "pages": pages}, indent=2, ensure_ascii=False))
    finally:
        browser.close()
