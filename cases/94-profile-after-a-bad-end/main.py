# pip install playwright==1.60.0 requests
# env: CDPFLEET_DEDICATED_API_KEY, PROXY_URL
import json
import os
import secrets
import time

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_DEDICATED_API_KEY"]
PROXY = os.environ["PROXY_URL"]
NAME = f"case94-python-{secrets.token_hex(4)}"  # one profile per run
SITE = "https://httpbin.org/html"
# The ways a session ends, in order. Each launch first reads what the previous end left, then writes its own values.
ENDS = [
    {"end": "close", "how": "browser.close()"},
    {"end": "idle", "how": "inactivity_timeout 20 s", "launch": {"inactivity_timeout": "20s"}},
    {"end": "kill", "how": "DELETE /v1/me/threads/{id}"},
    {"end": "crash_now", "how": "browser crash right after the write", "launch": {"cdp": True}, "crash_after": 0},
    {"end": "crash_after_35s", "how": "browser crash 35 s after the write", "launch": {"cdp": True}, "crash_after": 35},
]
# A login cookie (with an expiry, as "Remember me" sets) and a localStorage value, both tagged.
WRITE_JS = """(tag) => {
  document.cookie = `login=${tag}; max-age=2592000; path=/`;
  localStorage.setItem('cart', tag);
}"""
READ_JS = """() => ({ cookie: (document.cookie.match(/(?:^|; )login=([^;]+)/) || [])[1] ?? null, local: localStorage.getItem('cart') })"""


def api(method, path):
    res = requests.request(method, f"https://cdpfleet.com{path}", headers={"x-api-key": KEY}, timeout=30)
    try:
        return res.status_code, res.json()
    except ValueError:
        return res.status_code, {}


def profile_info():
    return next((p for p in api("GET", "/v1/me/profiles")[1].get("profiles", []) if p["name"] == NAME), None)


def wait_for_version(version, since):
    """The node saves the profile once the session's browser has exited: wait for the next version."""
    for _ in range(90):
        p = profile_info()
        if p and p["version"] >= version and not p["in_use"]:
            return {"version": p["version"], "bytes": p["bytes"], "last_error": p["last_error"], "save_s": round(time.time() - since, 1)}
        time.sleep(2)
    return None


def end_reason(session_id):
    for _ in range(15):
        s = next((x for x in api("GET", "/v1/me/sessions?limit=50")[1].get("sessions", []) if x.get("session_id") == session_id), None)
        if s and s.get("end_reason"):
            return s["end_reason"]
        time.sleep(2)
    return None


def launch(p, extra=None):
    """Launch Chrome with the profile; a just-ended session can hold the profile or the fleet can be full for a moment."""
    extra = extra or {}
    for attempt in range(1, 7):
        res = requests.post("https://starter.cdpfleet.com/chrome/session", headers={"x-api-key": KEY}, timeout=60,
                            json={"proxy": PROXY, "headless": True, "profile": NAME, **extra})
        body = res.json()
        if res.ok:
            if extra.get("cdp"):
                browser = p.chromium.connect_over_cdp(body["cdpUrl"], headers={"x-api-key": KEY})
            else:
                browser = p.chromium.connect(body["wsUrl"], headers={"x-api-key": KEY})
            context = browser.contexts[0]  # the profile: a new_context() would not be saved
            return body["sessionId"], browser, (context.pages[0] if context.pages else context.new_page())
        if attempt == 6 or res.status_code not in (409, 429, 503):
            raise RuntimeError(f"launch {res.status_code} {body.get('error')}")
        time.sleep(float(res.headers.get("retry-after") or 5))


def go(page, url):
    """Proxies drop a tunnel now and then: up to two retries."""
    for attempt in range(1, 4):
        try:
            return page.goto(url, timeout=60000)
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2)


def write(page, tag):
    go(page, SITE)
    page.evaluate(WRITE_JS, tag)


def read(page):
    go(page, SITE)
    return page.evaluate(READ_JS)


out = {"profile_name_prefix": "case94-", "engine": "chrome", "baseline": {}, "ends": [], "node_crash": "not reproduced"}
with sync_playwright() as p:
    try:
        # Baseline: version 1 with tag "base", ended cleanly.
        _, b0, page0 = launch(p)
        write(page0, "base")
        b0.close()
        out["baseline"] = wait_for_version(1, time.time())

        expected = "base"
        for e in ENDS:
            sid, browser, page = launch(p, e.get("launch"))
            row = {"end": e["end"], "how": e["how"], "found_at_start": read(page), "expected_at_start": expected}
            write(page, e["end"])
            before = (profile_info() or {}).get("version", 0)
            t = time.time()
            if e["end"] == "close":
                browser.close()
            elif e["end"] == "idle":
                pass  # nothing more: the session ends itself 20 s after the last activity
            elif e["end"] == "kill":
                row["kill_status"] = api("DELETE", f"/v1/me/threads/{sid}")[0]
            else:
                time.sleep(e["crash_after"])
                cdp = browser.new_browser_cdp_session()
                try:
                    cdp.send("Browser.crash")  # the browser dies before it can answer
                except Exception:
                    pass
            row["saved"] = wait_for_version(before + 1, t)
            row["end_reason"] = end_reason(sid)
            try:
                browser.close()
            except Exception:
                pass
            out["ends"].append(row)
            expected = e["end"]
        # What each end left is what the next launch found; the last end's is read by one more launch.
        for i, row in enumerate(out["ends"][:-1]):
            row["came_back"] = out["ends"][i + 1]["found_at_start"]
        _, last, page = launch(p)
        out["ends"][-1]["came_back"] = read(page)
        last.close()
    finally:
        for _ in range(60):
            if not (profile_info() or {}).get("in_use"):
                break
            time.sleep(2)
        status, _ = api("DELETE", f"/v1/me/profiles/{NAME}")
        out["deleted"] = status == 200 and profile_info() is None
print(json.dumps(out, indent=2))
