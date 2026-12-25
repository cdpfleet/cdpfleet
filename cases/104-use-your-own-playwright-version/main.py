# pip install playwright==1.60.0 requests
# env: CDPFLEET_API_KEY
# Playwright's own protocol needs the client and the server on the same Playwright version. This program asks every
# browser which versions it serves, launches with and without `playwright_client`, connects with the installed client
# (1.60) and records what each connect gets: a page, or the 428 playwright_version_mismatch.
import json, os, re, time
from datetime import datetime, timezone
from importlib.metadata import version

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_API_KEY"]
STARTER = "https://starter.cdpfleet.com"
API = "https://cdpfleet.com"
ENGINES = ["chrome", "edge", "brave", "opera", "whale", "yandex", "chromium", "patchright", "rebrowser", "camoufox", "firefox", "webkit"]
# The installed client's version, major.minor: what `playwright_client` should say.
CLIENT = ".".join(version("playwright").split(".")[:2])


def launch(engine, body):
    r = requests.post(f"{STARTER}/{engine}/session", headers={"x-api-key": KEY}, json=body, timeout=90)
    return r.status_code, r.json()


def end(session_id):
    requests.delete(f"{API}/v1/me/threads/{session_id}", headers={"x-api-key": KEY}, timeout=30)


# 1. Which versions each browser serves: a version none of them has (1.52) is refused before a browser starts, and
#    the refusal lists the versions that browser does have.
engines = []
for engine in ENGINES:
    status, body = launch(engine, {"playwright_client": "1.52"})
    if body.get("sessionId"):
        end(body["sessionId"])
    engines.append({"engine": engine, "status": status, "error": body.get("error"), "supported": body.get("supported", [])})
    time.sleep(0.7)


# 2. Launch, connect with the installed client, load a page, end the session.
def attempt(pw, label, engine, sent):
    status, body = launch(engine, sent)
    out = {"label": label, "engine": engine, "sent": sent, "launch_status": status, "error": body.get("error"),
           "playwright_version": body.get("playwright_version"), "connect": None}
    if status != 200:
        out["supported"] = body.get("supported")
        time.sleep(0.7)
        return out
    via = "cdp" if sent.get("cdp") else "playwright"
    kind = pw.firefox if engine in ("firefox", "camoufox") else pw.chromium
    try:
        if sent.get("cdp"):
            browser = pw.chromium.connect_over_cdp(body["cdpUrl"], headers={"x-api-key": KEY})
        else:
            browser = kind.connect(body["wsUrl"], headers={"x-api-key": KEY}, timeout=60000)
        page = browser.new_page()
        page.goto("https://example.com/", timeout=45000)
        out["connect"] = {"ok": True, "via": via, "title": page.title()}
        browser.close()
    except Exception as e:
        m = str(e)
        code = re.search(r"\b(4\d\d)\b", m)
        err = re.search(r"playwright_version_mismatch|unsupported_playwright_version", m)
        out["connect"] = {"ok": False, "via": via, "status": int(code.group(1)) if code else None, "error": err.group(0) if err else None,
                          "message": re.sub(r"wss://\S+ ", "", m.split("\n")[0])[:300]}
    end(body["sessionId"])
    time.sleep(0.7)
    return out


with sync_playwright() as pw:
    attempts = [
        attempt(pw, "no playwright_client", "firefox", {}),
        attempt(pw, "playwright_client 1.64", "firefox", {"playwright_client": "1.64"}),
        attempt(pw, f"playwright_client {CLIENT} (the installed client)", "firefox", {"playwright_client": CLIENT}),
        attempt(pw, "no playwright_client", "rebrowser", {}),
        attempt(pw, f"playwright_client {CLIENT} (the installed client)", "rebrowser", {"playwright_client": CLIENT}),
        # CDP isn't Playwright's own protocol: any client version connects over CDP (Chromium browsers that offer it).
        attempt(pw, "cdp: true, connect over CDP", "chrome", {"cdp": True}),
    ]

print(json.dumps({"measured_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "language": "python", "client": CLIENT,
                  "engines": engines, "attempts": attempts}, indent=2))
