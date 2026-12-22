# Python 3.9+, pip install playwright==1.60.0 requests. env: CDPFLEET_DEDICATED_API_KEY (Reach a protected page comes with paid plans)
# A marketplace search behind a bot check, three ways, one after another:
#   1. plain: a headless Chrome of ours opens it straight away;
#   2. Reach a protected page: the tool tries its browser setups one by one, each on a fresh residential IP, until
#      one gets through, and hands back how (browser, launch options, proxy token, cookies, browser identity);
#   3. reuse: your own Playwright session started with what it handed back opens the page again.
import datetime
import json
import os
import re
import time

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_DEDICATED_API_KEY"]
API = "https://cdpfleet.com"
URL = "https://www.etsy.com/search?q=desk%20lamp"
http = requests.Session()
http.headers["x-api-key"] = KEY
t0 = time.time()
out = {"measured_at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"), "language": "python", "url": URL}


def look(page, res, started):
    """Reached = an answer below 400 with more than 1,500 characters of text (the tool's own rule)."""
    try:
        text = page.locator("body").inner_text()
    except Exception:
        text = ""
    return {"http_status": res.status if res else None, "title": page.title(), "text_chars": len(text),
            "mentions_query": bool(re.search(r"desk lamp", text, re.I)), "seconds": round(time.time() - started, 1)}


def session(p, engine, launch):
    res = http.post(f"https://starter.cdpfleet.com/{engine}/session", json=launch, timeout=180)
    if not res.ok:
        raise RuntimeError(f"launch {engine}: {res.status_code} {res.text}")
    family = p.firefox if engine in ("camoufox", "firefox") else p.chromium
    return family.connect(res.json()["wsUrl"], headers={"x-api-key": KEY})


def goto(page, url):
    """The page's response, or None and the error's first line."""
    try:
        res, error = page.goto(url, wait_until="domcontentloaded", timeout=60000), None
    except Exception as e:
        res, error = None, str(e).split("\n")[0][:160]
    page.wait_for_timeout(5000)
    return res, error


with sync_playwright() as p:
    # 1. Plain: headless Chrome on the plan's own exit, straight to the page.
    started = time.time()
    plain = session(p, "chrome", {"headless": "new"})
    try:
        page = plain.new_context().new_page()
        out["plain"] = look(page, goto(page, URL)[0], started)
    finally:
        plain.close()

    # 2. Reach a protected page. A run takes minutes: the first answer is usually 202, then poll the run.
    run = http.post(f"{API}/v1/tools/reach-page", json={"url": URL, "country": "us", "max_attempts": 6, "expect": {"text": "desk lamp"}}, timeout=120).json()
    while run.get("status") in ("running", "queued"):
        run = http.get(f"{API}/v1/tools/runs/{run['run_id']}?wait=50", timeout=120).json()
    r = run.get("result") or {}
    reuse = r.get("reuse")
    out["reach"] = {
        "ok": r.get("ok", False), "learned": r.get("learned"), "tried_first": (r.get("order") or [None])[0],
        "attempts": [{"recipe": a["recipe"], "outcome": a["outcome"], "where": a.get("where"), "http_status": a.get("http_status"),
                      "block": (a.get("block") or {}).get("vendor"), "seconds": a.get("seconds")} for a in r.get("attempts", [])],
        "winner": (r.get("strategy_used") or {}).get("recipe"), "engine": reuse["browser"] if reuse else None,
        "seconds": r.get("seconds"), "resi_mb": r.get("resi_mb"), "cookies": len((r.get("cookies") or {}).get("cookies", [])),
        "has_ua_override": bool(reuse and reuse.get("user_agent_override")), "expires_at": reuse["expires_at"] if reuse else None,
    }

    # 3. Reuse: the same browser, launch options and sticky residential IP (the proxy token), the run's cookies,
    #    and, for Chromium setups, its context options and browser identity. Valid while that IP lives.
    #    The sticky exit can fail a connection now and then (a TLS or tunnel error page): then try once more on the same IP.
    if r.get("ok") and reuse:
        out["reuse_failed"] = []
        for n in (1, 2):
            started = time.time()
            own = session(p, reuse["browser"], reuse["launch"])
            try:
                # Chromium setups hand back their context options (locale, timezone, screen); Camoufox makes its own from the IP.
                ctx = dict(reuse.get("context") or {})
                ctx.pop("defaultBrowserType", None)
                names = {"userAgent": "user_agent", "timezoneId": "timezone_id", "deviceScaleFactor": "device_scale_factor",
                         "isMobile": "is_mobile", "hasTouch": "has_touch"}
                context = own.new_context(**{names.get(k, k): v for k, v in ctx.items()}, storage_state=r["cookies"])
                page = context.new_page()
                if reuse.get("user_agent_override"):
                    context.new_cdp_session(page).send("Emulation.setUserAgentOverride", reuse["user_agent_override"])
                res, error = goto(page, r["final_url"])
                seen = {"browser": reuse["browser"], "try": n, **look(page, res, started), "error": error}
            finally:
                own.close()
            if (seen["http_status"] == 200 and seen["text_chars"] > 1500) or n == 2:
                out["reuse"] = seen
                break
            out["reuse_failed"].append(seen)

out["total_s"] = round(time.time() - t0)
print(json.dumps(out, indent=2))
