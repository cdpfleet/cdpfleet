# Python 3.9+, pip install requests. env: CDPFLEET_API_KEY
import datetime
import json
import os
import time
from urllib.parse import urlparse

import requests

KEY = os.environ["CDPFLEET_API_KEY"]
API = "https://cdpfleet.com"
COUNTRIES = ["de", "jp", "br", "in", "tr"]
PAGES = [
    {"kind": "subscription plans", "tool": "price", "url": "https://help.netflix.com/en/node/24926", "selector": "h3 + ul > li"},
    {"kind": "international retailer", "tool": "price", "url": "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition", "selector": None},
    {"kind": "software pricing", "tool": "price", "url": "https://www.jetbrains.com/idea/buy/", "selector": '[data-test="product-price"]'},
    {"kind": "streaming plans (one country)", "tool": "access", "url": "https://www.hulu.com/welcome", "selector": None},
]
LIVE = {"page": "software pricing", "country": "jp"}  # the result row reproduced in a live tab

http = requests.Session()
http.headers["x-api-key"] = KEY


def call(method, path, body=None):
    res = http.request(method, API + path, json=body, timeout=120)
    try:
        data = res.json()
    except ValueError:
        data = {}
    return res.status_code, data


def check_one(page, cc):
    """One country in one check, the way the tool page runs it: start it, then read it until it is done."""
    body = {"url": page["url"], "countries": [cc], "max_wait": 60, "wait": 50}
    if page["selector"]:
        body["selector"] = page["selector"]
    status, data = call("POST", f"/v1/tools/{page['tool']}-check", body)
    if status not in (200, 202):
        return {"country": cc, "state": "done", "error": data.get("error") or f"http_{status}", "message": data.get("message")}
    while data.get("status") == "running":
        _, data = call("GET", f"/v1/tools/checks/{data['check_id']}?wait=50")
    row = dict(data["results"][cc])
    row.pop("call_id", None)  # ids of our own calls, not part of what the country saw
    row.pop("screenshot_url", None)  # a link that needs no key: never publish it
    return row


pages = []
for page in PAGES:  # one page, one country at a time: one browser on each site at any moment
    results = {}
    for cc in COUNTRIES:
        row = check_one(page, cc)
        # A country's exit can be down for a minute (country_unavailable): wait and try again. A timeout is retried at once.
        for _ in range(2):
            if not (row.get("error") and not row.get("http_status")):
                break
            if row["error"] == "country_unavailable":
                time.sleep(30)
            row = check_one(page, cc)
        results[cc] = row
    pages.append({"kind": page["kind"], "tool": page["tool"], "url": page["url"], "selector": page["selector"], "results": results})

# The "Live tab" button under one result row: a remote tab on that row's final URL, in that country.
source = next(p for p in pages if p["kind"] == LIVE["page"])
row = source["results"][LIVE["country"]]
live = {"page": LIVE["page"], "country": LIVE["country"], "row_price": row.get("price"), "row_final_url": row.get("final_url")}
status, opened = call("POST", "/v1/functions/livetab", {"url": row.get("final_url") or source["url"], "country": LIVE["country"], "max_duration": 180, "idle_timeout": 120})
live["open_status"] = status
live["live_url_host"] = urlparse(opened["live_url"]).netloc if opened.get("live_url") else None  # the link itself controls the tab: not printed
if opened.get("livetab_id"):
    tab = {}
    for _ in range(20):
        _, tab = call("GET", f"/v1/functions/livetab/{opened['livetab_id']}")
        if tab.get("title") and tab.get("url") and tab["url"] != "about:blank":
            break
        time.sleep(3)
    live["tab"] = {"status": tab.get("status"), "url": tab.get("url"), "title": tab.get("title")}
    live["close_status"] = call("DELETE", f"/v1/functions/livetab/{opened['livetab_id']}")[0]
# The row's "Code" button: the same page in the same country as one scrape call, reading the same selector.
status, code = call("POST", "/v1/functions/scrape", {
    "url": source["url"], "country": LIVE["country"], "formats": ["screenshot"], "extract": {"title": "title", "price": source["selector"]}, "max_wait": 60,
})
extract = code.get("extract") or {}
live["code"] = {"status": status, "http_status": code.get("status"), "final_url": code.get("url"), "price_text": extract.get("price"), "title": extract.get("title")}

print(json.dumps({"measured_at": datetime.date.today().isoformat(), "countries": COUNTRIES, "pages": pages, "live": live}, indent=2, ensure_ascii=False))
