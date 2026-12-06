# pip install requests
# env: CDPFLEET_API_KEY (a paid plan: monitors aren't on Community)
import json
import os
import re
import time
from datetime import datetime, timezone

import requests

KEY = os.environ["CDPFLEET_API_KEY"]
API = "https://cdpfleet.com"
LIVE_PAGE = "https://api.coinbase.com/v2/prices/BTC-USD/spot"  # a public price that moves every few seconds
MAX_RUNS = 4  # checks to trigger at most in the live part while waiting for a change
HEADERS = {"x-api-key": KEY}


def api(method, path, body=None):
    return requests.request(method, API + path, headers=HEADERS, json=body, timeout=90)


def ms(iso):  # an API timestamp as epoch milliseconds
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000


def r1(x):
    return round(x * 10) / 10


def all_changes(mid):
    """Every change a monitor recorded, oldest first (the API pages newest first, 200 at a time)."""
    out, cursor = [], None
    while True:
        params = {"limit": 200}
        if cursor:
            params["cursor"] = cursor
        page = requests.get(f"{API}/v1/monitors/{mid}/changes", headers=HEADERS, params=params, timeout=90).json()
        out += page["changes"]
        if len(page["changes"]) < 200:
            return out[::-1]
        cursor = page["next_cursor"]


def added(preview):
    """The lines a change added, on one line: what the page said after it."""
    lines = [l[1:].strip() for l in preview.split("\n") if l.startswith("+") and not l.startswith("+++")]
    return " | ".join(lines)[:120]


out = {}

# 1. The report: every monitor on the account, what it checked and what it caught.
monitors = api("GET", "/v1/monitors").json()["monitors"]
out["week"] = {"monitors": []}
for m in monitors:
    changes = all_changes(m["monitor_id"])
    per_day = {}
    for c in changes:
        per_day[c["at"][:10]] = per_day.get(c["at"][:10], 0) + 1
    hours = (ms(m["last_run_at"]) - ms(m["created_at"])) / 3600000
    out["week"]["monitors"].append({
        "url": m["url"], "selector": m["selector"], "every": m["every"], "created_at": m["created_at"],
        "hours_watched": r1(hours), "checks": m["checks"], "changes": m["changes"], "changes_listed": len(changes),
        "changes_per_day": per_day, "last_status": m["last_status"], "last_error": m["last_error"],
        "first_change": {"at": changes[0]["at"], "added": added(changes[0]["preview"])} if changes else None,
        "last_change": {"at": changes[-1]["at"], "added": added(changes[-1]["preview"])} if changes else None,
    })

# What the checks cost: each one is a function:scrape session in the account's history.
if monitors:
    frm = sorted(m["created_at"] for m in monitors)[0]
    # up to a minute after the monitors' latest check, so checks run by hand afterwards don't count
    latest = max(ms(m["last_run_at"]) for m in monitors) + 60000
    to = datetime.fromtimestamp(latest / 1000, timezone.utc).isoformat().replace("+00:00", "Z")
    sessions = []
    while True:
        page = requests.get(f"{API}/v1/me/sessions", headers=HEADERS,
                            params={"from": frm, "to": to, "limit": 1000}, timeout=90).json()["sessions"]
        sessions += page
        if len(page) < 1000:
            break
        to = page[-1]["started_at"]  # newest first: continue before the oldest one
    scrapes = [s for s in sessions if s["engine"] == "function:scrape" and s["ended_at"]]
    ends = {}
    for s in scrapes:
        ends[s["end_reason"]] = ends.get(s["end_reason"], 0) + 1
    thread_seconds = sum((ms(s["ended_at"]) - ms(s["started_at"])) / 1000 * s["weight"] for s in scrapes)
    out["week"]["billing"] = {
        "from": frm, "scrape_sessions": len(scrapes), "end_reasons": ends,
        "thread_seconds": round(thread_seconds),
        "thread_seconds_per_check": r1(thread_seconds / len(scrapes)) if scrapes else None,
    }

# 2. Live: a fresh monitor on a page that moves, checked by hand until it reports a change, then deleted.
created = api("POST", "/v1/monitors", {"url": LIVE_PAGE, "format": "text", "every": "1h"})
mid = created.json().get("monitor_id")
out["live"] = {"create_status": created.status_code, "runs": []}
try:
    for n in range(1, MAX_RUNS + 1):
        before = api("GET", f"/v1/monitors/{mid}").json()["checks"]
        run = api("POST", f"/v1/monitors/{mid}/run")
        t0 = time.time()
        while True:
            time.sleep(0.5)
            m = api("GET", f"/v1/monitors/{mid}").json()
            if m["checks"] != before or time.time() - t0 > 90:
                break
        out["live"]["runs"].append({"n": n, "run_status": run.status_code, "status": m["last_status"],
                                    "error": m["last_error"], "seconds": r1(time.time() - t0)})
        if m["last_status"] == "changed":
            break
        time.sleep(5)
    changes = all_changes(mid)
    out["live"]["changes"] = len(changes)
    out["live"]["change_added"] = re.sub(r"[0-9]", "0", added(changes[0]["preview"])) if changes else None  # the price itself varies
finally:
    deleted = api("DELETE", f"/v1/monitors/{mid}")
    out["live"]["deleted"] = {"status": deleted.status_code, "get_after": api("GET", f"/v1/monitors/{mid}").status_code}

out["measured_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%d")
print(json.dumps(out, indent=2, ensure_ascii=False))
