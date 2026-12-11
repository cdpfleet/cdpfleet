# pip install playwright==1.60.0 requests. env: CDPFLEET_DEDICATED_API_KEY
# The three snippets a newcomer copies in their first hour, as published, timed:
#   1. /docs/start "From code": launch a browser, connect, open a page, print its title, close.
#   2. /docs/functions/screenshot: a full-page screenshot through the Functions API.
#   3. /docs/functions/scrape: a page as Markdown + links, with two CSS selectors extracted to JSON.
# The only change from the published code: the key comes from CDPFLEET_DEDICATED_API_KEY (our measuring
# account) instead of CDPFLEET_API_KEY, and each call is timed.
import json
import os
import time
from datetime import datetime, timezone

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_DEDICATED_API_KEY"]


def ms(t0):
    return round((time.perf_counter() - t0) * 1000)


t = {}
out = {"measured_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "language": "python"}

# 1. /docs/start — launch, connect, open, title, close
t0 = time.perf_counter()
res = requests.post(
    "https://starter.cdpfleet.com/chromium/session",
    headers={"x-api-key": KEY},
    json={
        "headless": "new",
    },
    timeout=60,
)
res.raise_for_status()
ws_url = res.json()["wsUrl"]
t["launch_ms"] = ms(t0)

with sync_playwright() as p:
    t0 = time.perf_counter()
    browser = p.chromium.connect(ws_url, headers={"x-api-key": KEY})
    t["connect_ms"] = ms(t0)
    t0 = time.perf_counter()
    page = browser.new_page()
    page.goto("https://example.com")
    t["goto_ms"] = ms(t0)
    out["title"] = page.title()
    t0 = time.perf_counter()
    browser.close()  # ends the session and stops billing
    t["close_ms"] = ms(t0)
t["first_page_ms"] = t["launch_ms"] + t["connect_ms"] + t["goto_ms"] + t["close_ms"]

# 2. /docs/functions/screenshot
t0 = time.perf_counter()
r = requests.post(
    "https://cdpfleet.com/v1/functions/screenshot",
    headers={"x-api-key": KEY},
    json={
        "url": "https://example.com/",
        "country": "de",
        "full_page": True,
    },
    timeout=30,
)
if not r.ok:
    raise SystemExit(f"{r.status_code} {r.text}")
t["screenshot_ms"] = ms(t0)
out["screenshot"] = {"status": r.status_code, "content_type": r.headers.get("content-type"), "bytes": len(r.content), "png": r.content[1:4] == b"PNG"}

# 3. /docs/functions/scrape
t0 = time.perf_counter()
r = requests.post(
    "https://cdpfleet.com/v1/functions/scrape",
    headers={"x-api-key": KEY},
    json={
        "url": "https://books.toscrape.com/",
        "formats": ["markdown", "links"],
        "extract": {
            "title": "h1",
            "prices": {"selector": ".price_color", "all": True},
        },
    },
    timeout=30,
)
if not r.ok:
    raise SystemExit(f"{r.status_code} {r.text}")
data = r.json()
t["scrape_ms"] = ms(t0)
extract = data.get("extract") or {}
prices = extract.get("prices") or []
out["scrape"] = {
    "status": r.status_code,
    "title": extract.get("title"),
    "prices": len(prices),
    "first_price": prices[0] if prices else None,
    "markdown_chars": len(data.get("markdown") or ""),
    "links": len(data.get("links") or []),
}

t["total_ms"] = t["first_page_ms"] + t["screenshot_ms"] + t["scrape_ms"]
out["timings"] = t
print(json.dumps(out, indent=2, ensure_ascii=False))
