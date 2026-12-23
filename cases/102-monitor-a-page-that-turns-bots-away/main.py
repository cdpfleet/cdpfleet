# Python 3.9+, pip install requests. env: CDPFLEET_DEDICATED_API_KEY (Best coverage comes with dedicated plans of 2+ threads)
# The same marketplace search watched by two monitors, one after the other:
#   1. a plain monitor: each check reads the page with a plain browser of the Functions service;
#   2. a monitor with Best coverage ("browser": "best"): each check reaches the page through real browser setups on
#      residential IPs first, and says in last_coverage which setup got through, on which attempt.
# A new monitor checks right away; the program waits for that first check, prints it, and deletes the monitor.
import datetime
import json
import os
import time

import requests

KEY = os.environ["CDPFLEET_DEDICATED_API_KEY"]
API = "https://cdpfleet.com"
URL = "https://www.etsy.com/search?q=desk%20lamp"
http = requests.Session()
http.headers["x-api-key"] = KEY
t0 = time.time()
out = {"measured_at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"), "language": "python", "url": URL}


def call(method, path, body=None):
    r = http.request(method, API + path, json=body, timeout=120)
    if not r.ok:
        raise RuntimeError(f"{method} {path}: {r.status_code} {r.text}")
    return r.json()


def first_check(body):
    """Create a monitor, wait for its first check (every 10 s, up to 20 minutes), delete it."""
    started = time.time()
    mid = call("POST", "/v1/monitors", body)["monitor_id"]
    try:
        m = call("GET", f"/v1/monitors/{mid}")
        while m["checks"] == 0 and time.time() - started < 20 * 60:
            time.sleep(10)
            m = call("GET", f"/v1/monitors/{mid}")
        seen = {"status": m["last_status"], "error": m["last_error"], "seconds": round(time.time() - started)}
        c = m.get("last_coverage")
        if c:
            seen["coverage"] = {"recipe": c["recipe"], "name": c["name"], "attempt": c["attempt"], "tried_first": c["tried_first"],
                                "learned": c["learned"], "attempts": [{"recipe": a["recipe"], "outcome": a["outcome"]} for a in c["attempts"]]}
        return seen
    finally:
        call("DELETE", f"/v1/monitors/{mid}")


watch = {"url": URL, "format": "text", "every": "1h"}
out["plain"] = first_check(watch)
out["best"] = first_check({**watch, "browser": "best"})
out["total_s"] = round(time.time() - t0)
print(json.dumps(out, indent=2))
