# pip install playwright==1.60.0 requests
# env: CDPFLEET_API_KEY
# Four public pages, one after another: the Find the hidden API tool says which response holds a value; then the page
# is rendered in a cloud Chrome (time and bytes until that data arrived), and the public endpoint meant for the data
# is called directly with plain HTTP (time and bytes of one compressed answer).
import datetime
import gzip
import json
import os
import re
import time
from urllib.parse import parse_qs, urlparse

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_API_KEY"]
UA = "cdpfleet-cases/1.0 (https://cdpfleet.com/docs/cases)"  # Wikimedia asks API clients to say who they are


def pageviews_direct(seen):
    # The same days from the Wikimedia REST API, which is documented for direct use.
    q = parse_qs(urlparse(seen).query)
    d = lambda k: q[k][0].replace("-", "")
    return ("https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/Web_scraping/daily/"
            f"{d('start')}/{d('end')}")


PAGES = [
    {"kind": "infinite-scroll sandbox", "url": "https://quotes.toscrape.com/scroll", "find": "Einstein",
     "endpoint": r"quotes\.toscrape\.com/api/quotes\?page=1", "path": r"\.author\.name$",
     "direct": lambda seen: "https://quotes.toscrape.com/api/quotes?page=1",
     "value": lambda j: j["quotes"][0]["author"]["name"]},
    # The page asks Algolia with a search key it ships; Hacker News Search publishes its own API for this.
    {"kind": "site search", "url": "https://hn.algolia.com/?q=playwright", "find": "playwright",
     "endpoint": r"algolia(net)?\.(com|net)/1/indexes/[^/]+/query", "path": r"^\$\.hits\[0\]\.title$",
     "direct": lambda seen: "https://hn.algolia.com/api/v1/search?query=playwright",
     "value": lambda j: j["hits"][0]["title"], "values": lambda j: [h["title"] for h in j["hits"]]},
    {"kind": "stats dashboard", "url": "https://pageviews.wmcloud.org/?project=en.wikipedia.org&pages=Web_scraping&range=latest-30",
     "find": "Web scraping", "endpoint": r"pageviews\.wmcloud\.org/api/metrics/pageviews/", "path": r"^\$\.pages\[0\]\.title$",
     "direct": pageviews_direct,
     "value": lambda j: j["pages"][0]["total"] if "pages" in j else sum(i["views"] for i in j["items"]),
     "own": True},  # also try the page's own endpoint without the page
    {"kind": "encyclopedia article", "url": "https://en.wikipedia.org/wiki/Web_scraping", "find": "Web scraping",
     "endpoint": None,  # the article arrives as HTML
     "direct": lambda seen: "https://en.wikipedia.org/api/rest_v1/page/summary/Web_scraping",
     "value": lambda j: j["title"]},
]


def find_hidden_api(page):
    # One Toolbox run: POST /v1/tools/hidden-api, waiting up to 55 s for the answer.
    t0 = time.perf_counter()
    res = requests.post("https://cdpfleet.com/v1/tools/hidden-api", headers={"x-api-key": KEY},
                        json={"url": page["url"], "find": page["find"], "wait_for": 4000}, timeout=90)  # 4 s after the load: search boxes ask late
    run = res.json()
    if res.status_code != 200:
        raise RuntimeError(f"hidden-api {res.status_code} {run}")
    r = run.get("result")
    if not r or r.get("error") or "requests" not in r:
        raise RuntimeError(f"hidden-api run {run.get('run_id')}: {json.dumps(r)[:300]}")
    # Where the value is: the path we read below if the tool lists it (a value can be in several fields).
    hits = [f for f in (r.get("found") or []) if f["source"] == "request" and re.search(page["endpoint"], f["url"])] if page["endpoint"] else []
    hit = next((f for f in hits if re.search(page["path"], f["path"])), hits[0] if hits else None)
    req = next((q for q in r["requests"] if q["url"] == hit["url"]), None) if hit else None
    return {
        "ms": round((time.perf_counter() - t0) * 1000), "status": r["http_status"], "json_requests": r["json_requests"],
        "embedded": len(r["embedded"]), "found": len(r.get("found") or []),
        "endpoint": hit["url"].split("?")[0] if hit else None, "endpoint_url": hit["url"] if hit else None,
        "path": hit["path"] if hit else None, "endpoint_bytes": req["bytes"] if req else None,
        "page_value": page["value"](req["json"]) if req else None,
        "page_values": page["values"](req["json"]) if req and "values" in page else None,
    }


def render(browser, page):
    # The page in a fresh context: time until the data response finished (the HTML for the article) and the load
    # event, and the response bodies downloaded until both happened, as sent over the network (compressed).
    context = browser.new_context()
    tab = context.new_page()
    seen = {"bodies": 0, "requests": 0, "data_ms": None}
    t0 = time.perf_counter()

    def finished(req):
        is_data = re.search(page["endpoint"], req.url) if page["endpoint"] else req.resource_type == "document"
        if is_data and seen["data_ms"] is None:
            seen["data_ms"] = round((time.perf_counter() - t0) * 1000)
        try:
            s = req.sizes()
        except Exception:
            return
        seen["bodies"] += s["responseBodySize"]
        seen["requests"] += 1

    tab.on("requestfinished", finished)
    tab.goto(page["url"], wait_until="load", timeout=45000)
    load_ms = round((time.perf_counter() - t0) * 1000)
    deadline = time.perf_counter() + 20
    while seen["data_ms"] is None and time.perf_counter() < deadline:
        tab.wait_for_timeout(100)  # events are only delivered while Playwright waits
    done_ms = round((time.perf_counter() - t0) * 1000)
    tab.wait_for_timeout(500)  # let the last sizes() calls land
    out = {"load_ms": load_ms, "data_ms": seen["data_ms"], "done_ms": done_ms, "requests": seen["requests"], "body_bytes": seen["bodies"]}
    context.close()
    return out


def get(url):
    # Plain HTTPS GET, gzip asked for, nothing decompressed until the bytes are counted.
    t0 = time.perf_counter()
    r = requests.get(url, headers={"user-agent": UA, "accept-encoding": "gzip", "accept": "application/json"}, stream=True, timeout=30)
    raw = r.raw.read(decode_content=False)
    ms = round((time.perf_counter() - t0) * 1000)
    enc = r.headers.get("content-encoding") or "none"
    body = gzip.decompress(raw) if enc == "gzip" else raw
    return {"status": r.status_code, "ms": ms, "bytes": len(raw), "encoding": enc, "body": body.decode("utf-8")}


launch = requests.post("https://starter.cdpfleet.com/chrome/session", headers={"x-api-key": KEY}, json={"headless": "new"}, timeout=60)
launch.raise_for_status()
ws_url = launch.json()["wsUrl"]
pages = []
with sync_playwright() as p:
    browser = p.chromium.connect(ws_url, headers={"x-api-key": KEY})
    try:
        for page in PAGES:
            tool = find_hidden_api(page)
            rendered = render(browser, page)
            direct_url = page["direct"](tool["endpoint_url"])
            d = get(direct_url)
            j = json.loads(d["body"])
            out = {
                "kind": page["kind"], "url": page["url"], "find": page["find"], "tool": tool, "rendered": rendered,
                "direct": {"url": direct_url, "status": d["status"], "ms": d["ms"], "bytes": d["bytes"], "encoding": d["encoding"],
                           "value": page["value"](j), "values": page["values"](j) if "values" in page else None},
            }
            if page.get("own"):
                o = get(tool["endpoint_url"])
                try:
                    error = (json.loads(o["body"]).get("error") or {}).get("code")
                except ValueError:
                    error = None
                out["own_endpoint"] = {"status": o["status"], "error": error}
            # Published without the endpoint's query (Hacker News Search's carries the site's search key), except the
            # dashboard's, which the direct call is built from.
            if not page.get("own"):
                del out["tool"]["endpoint_url"]
            pages.append(out)
        print(json.dumps({"measured_at": datetime.date.today().isoformat(), "browser": f"chrome {browser.version}", "pages": pages}, indent=2))
    finally:
        browser.close()
