# pip install requests
# env: CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
import json
import os
import random
import threading
import time
from datetime import date

import requests

STARTER = "https://starter.cdpfleet.com"
API = "https://cdpfleet.com"
KEY = os.environ["CDPFLEET_DEDICATED_API_KEY"]
PROXY = os.environ["PROXY_URL"]
T0 = time.time()


def at():
    return round(time.time() - T0, 1)


# One launch request. Nobody connects in this case, so a launched session is ended by the caller.
def launch_once(body, key=KEY):
    r = requests.post(f"{STARTER}/chromium/session", headers={"x-api-key": key},
                      json={"headless": True, "record": False, "proxy": PROXY, **body}, timeout=60)
    try:
        j = r.json()
    except ValueError:
        j = {}
    return {"status": r.status_code, "error": j.get("error"), "retry_after": r.headers.get("retry-after"),
            "session_id": j.get("sessionId")}


# The retry client.
#   429 (your own limit: threads, launch rate, quotas) -> wait exactly Retry-After, then try again.
#   503 (the fleet is busy or full)                    -> wait Retry-After, doubling per try, plus up to 20 % jitter.
#   anything else that isn't 200 (400, 401, 403, 402)  -> don't retry: the same request gets the same answer.
#   Give up when the next wait would end past the deadline.
def launch_with_retry(body, key=KEY, deadline_s=30):
    start = time.time()
    attempts = []
    n = 0
    while True:
        n += 1
        r = launch_once(body, key)
        a = {"at_s": at(), "status": r["status"], "error": r["error"], "retry_after": r["retry_after"]}
        attempts.append(a)
        if r["status"] == 200:
            return {"session_id": r["session_id"], "attempts": attempts}
        ra = float(r["retry_after"]) if r["retry_after"] else 0
        if r["status"] == 429 and ra > 0:
            wait = ra
        elif r["status"] == 503:
            wait = min((ra if ra > 0 else 5) * 2 ** (n - 1), 60) * (1 + random.random() * 0.2)
        else:
            a["decision"] = "give up: not retryable"
            return {"session_id": None, "attempts": attempts}
        if time.time() - start + wait > deadline_s:
            a["decision"] = "give up: deadline"
            return {"session_id": None, "attempts": attempts}
        a["decision"] = f"wait {wait:.1f} s"
        time.sleep(wait)


def end(sid):
    requests.delete(f"{API}/v1/me/threads/{sid}", headers={"x-api-key": KEY}, timeout=30)


def threads_left():
    return len(requests.get(f"{API}/v1/me/threads", headers={"x-api-key": KEY}, timeout=30).json()["threads"])


out = {"language": "python"}
held = []
try:
    # 1. Use every thread of the plan.
    out["threads"] = requests.get(f"{API}/v1/me", headers={"x-api-key": KEY}, timeout=30).json()["subscription"]["threads"]
    while len(held) < out["threads"]:
        r = launch_with_retry({})
        if not r["session_id"]:
            raise RuntimeError(f"could not fill: {r['attempts'][-1]}")
        held.append(r["session_id"])
    out["filled"] = len(held)

    # 2. With every thread busy and nothing about to end, a short deadline makes the client give up.
    short = launch_with_retry({}, deadline_s=2.5)
    if short["session_id"]:
        held.append(short["session_id"])
    out["deadline"] = {"deadline_s": 2.5, "attempts": short["attempts"], "got_session": short["session_id"] is not None}

    # 3. Another job finishes 3.5 s from now and frees a thread; meanwhile one more launch retries.
    def free_one():
        time.sleep(3.5)
        end(held.pop(0))
        out["freed_at_s"] = at()

    freeing = threading.Thread(target=free_one)
    freeing.start()
    extra = launch_with_retry({})
    freeing.join()
    if extra["session_id"]:
        held.append(extra["session_id"])
    out["extra"] = {"attempts": extra["attempts"], "got_session": extra["session_id"] is not None}
finally:
    while held:
        end(held.pop())

# 4. Answers that a retry can't fix: a bad option and a bad key, each tried once.
out["bad_option"] = launch_with_retry({"memory": 5})
out["bad_key"] = launch_with_retry({}, key="cdpfleet_not_a_real_key")
for r in (out["bad_option"], out["bad_key"]):
    if r["session_id"]:
        end(r["session_id"])

time.sleep(3)
out["threads_left"] = threads_left()
out["measured_at"] = date.today().isoformat()
print(json.dumps(out, indent=2))
