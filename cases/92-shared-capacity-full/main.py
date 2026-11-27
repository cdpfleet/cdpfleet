# pip install requests
# env: CDPFLEET_API_KEY (a shared plan), COMMUNITY_API_KEY (the free Community plan),
#      CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
import json
import os
import re
import time
from datetime import date

import requests

STARTER = "https://starter.cdpfleet.com"
API = "https://cdpfleet.com"
PROXY = os.environ["PROXY_URL"]
T0 = time.time()


def at():
    return round(time.time() - T0, 1)


# One launch request; the answer is all we look at (nobody connects, so the session is ended right after).
def launch(key, body):
    r = requests.post(f"{STARTER}/chromium/session", headers={"x-api-key": key},
                      json={"headless": True, "record": False, **body}, timeout=60)
    try:
        j = r.json()
    except ValueError:
        j = {}
    return {"status": r.status_code, "error": j.get("error"), "retry_after": r.headers.get("retry-after"),
            "in_use": j.get("in_use"), "session_id": j.get("sessionId")}


def end(key, sid):
    requests.delete(f"{API}/v1/me/threads/{sid}", headers={"x-api-key": key}, timeout=30)


def threads_left(key):
    return len(requests.get(f"{API}/v1/me/threads", headers={"x-api-key": key}, timeout=30).json()["threads"])


# What a client should do with each answer.
def meaning(r):
    if r["status"] == 200:
        return "launched"
    if r["status"] == 503 and re.search(r"capacity_full$", r["error"] or ""):
        return "the fleet is full: wait Retry-After and try again"
    if r["status"] == 429 and r["error"] == "threads_exceeded":
        return "your own plan is at its thread cap: end a session or wait for one"
    if r["status"] == 429 and r["error"] == "rate_limited":
        return "too many launches a second: slow down"
    return "other"


# 1. A shared plan: launch, and on a full fleet wait as Retry-After says, at most 4 tries.
def shared_plan():
    key = os.environ["CDPFLEET_API_KEY"]
    attempts = []
    for i in range(4):
        r = launch(key, {"proxy": PROXY})
        attempts.append({"at_s": at(), "status": r["status"], "error": r["error"], "retry_after": r["retry_after"], "meaning": meaning(r)})
        if r["status"] == 200:
            end(key, r["session_id"])
            break
        if not (r["status"] == 503 and r["retry_after"]):
            break
        if i < 3:
            time.sleep(float(r["retry_after"]))
    return {"attempts": attempts, "got_session": attempts[-1]["status"] == 200, "threads_left": threads_left(key)}


# 2. The free Community plan, on the Community proxy (no proxy given): one launch.
def community_plan():
    key = os.environ["COMMUNITY_API_KEY"]
    r = launch(key, {})
    if r["status"] == 200:
        end(key, r["session_id"])
    return {"status": r["status"], "error": r["error"], "retry_after": r["retry_after"], "meaning": meaning(r), "threads_left": threads_left(key)}


# 3. A dedicated plan: fill its own threads, then ask for one more.
def dedicated_plan():
    key = os.environ["CDPFLEET_DEDICATED_API_KEY"]
    threads = requests.get(f"{API}/v1/me", headers={"x-api-key": key}, timeout=30).json()["subscription"]["threads"]
    held = []
    try:
        while len(held) < threads:
            r = launch(key, {"proxy": PROXY})
            if r["status"] == 200:
                held.append(r["session_id"])
            elif r["status"] == 429 and r["error"] == "rate_limited":
                time.sleep(float(r["retry_after"] or 1))
            else:
                raise RuntimeError(f"hold {r['status']} {r['error']}")
            time.sleep(0.3)
        over = launch(key, {"proxy": PROXY})
        if over["status"] == 200:
            held.append(over["session_id"])
        return {"threads": threads, "held": min(len(held), threads),
                "over_cap": {"status": over["status"], "error": over["error"], "retry_after": over["retry_after"], "in_use": over["in_use"], "meaning": meaning(over)}}
    finally:
        for sid in held:
            end(key, sid)


out = {"language": "python"}
out["shared"] = shared_plan()
out["community"] = community_plan()
out["dedicated"] = dedicated_plan()
time.sleep(3)
out["dedicated"]["threads_left"] = threads_left(os.environ["CDPFLEET_DEDICATED_API_KEY"])
out["measured_at"] = date.today().isoformat()
print(json.dumps(out, indent=2))
