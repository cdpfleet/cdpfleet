# pip install playwright==1.60.0 requests. env: CDPFLEET_DEDICATED_API_KEY (a paid plan: private tabs come with paid plans)
# A private tab given to an AI agent and taken back:
#   1. save a private tab (a browser of ours with its own profile) and make an Agent (CDP) link for it;
#   2. the "agent" — here plain Playwright, connect_over_cdp on the link — sets a cookie and leaves on another page;
#   3. while it drives, the owner asks for a link to watch it;
#   4. the agent lets go, the owner turns the link off;
#   5. the owner reopens the tab from code: it comes back on the agent's page, with the agent's cookie;
#   6. the tab is deleted (profile and all).
import json
import os
import time
from datetime import datetime, timezone
from urllib.parse import urlparse

import requests
from playwright.sync_api import sync_playwright

KEY = os.environ["CDPFLEET_DEDICATED_API_KEY"]
API = "https://cdpfleet.com"
START = "https://httpbin.org/cookies"
BOOK = "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html"
COOKIE = f"python-{int(time.time() * 1000)}"  # a value only this run knows
T0 = time.time()


def at():
    return round(time.time() - T0, 1)


def call(method, path, body=None):
    r = requests.request(method, API + path, headers={"x-api-key": KEY}, json=body, timeout=90)
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, {}


def cookies(page):
    return json.loads(page.locator("body").inner_text())["cookies"]


def find_tab(tab_id):
    return next(x for x in call("GET", "/v1/me/private-tabs")[1]["tabs"] if x["id"] == tab_id)


def label(d):
    return d["label"] if d else None


out = {"measured_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "language": "python", "steps": []}


def step(name, **data):
    out["steps"].append({"step": name, "at_s": at(), **data})


# 1. A private tab and an Agent (CDP) link to it: 10 minutes of browser time, valid for an hour.
status, created = call("POST", "/v1/me/private-tabs", {"name": "case 100 python", "url": START})
tab = created["tab"]
step("save the tab", status=status, browser=tab["browser"], start_page=tab["url"])
try:
    status, shared = call("POST", f"/v1/me/private-tabs/{tab['id']}/shares", {"mode": "cdp", "minutes": 10, "expires_in_hours": 1, "label": "case 100 agent"})
    link = shared["share"]
    # The link is a key to the tab: print its host only.
    step("make an agent link", status=status, mode=link["mode"], minutes=link["minutes"], link_host=urlparse(link["cdp_url"]).hostname)

    with sync_playwright() as p:
        # 2. The agent: any CDP client given the link. Its first read of <link>/json/version opens the tab.
        t = time.time()
        agent = p.chromium.connect_over_cdp(link["cdp_url"])
        context = agent.contexts[0]
        page = context.pages[0] if context.pages else context.new_page()
        step("agent connects", connect_ms=round((time.time() - t) * 1000), contexts=len(agent.contexts))
        page.goto(f"https://httpbin.org/cookies/set?case100={COOKIE}")
        step("agent sets a cookie", url=page.url, cookies=cookies(page))

        # 3. The owner watches while the agent drives.
        status, watch = call("POST", f"/v1/me/private-tabs/{tab['id']}/watch", {})
        step("owner asks to watch", status=status, driver=label(watch.get("driver")),
             watch_link_host=urlparse(watch["watch_url"]).hostname if watch.get("watch_url") else None)

        page.goto(BOOK)
        step("agent opens a book page", url=page.url, title=page.title(), price=page.locator(".price_color").first.inner_text())
        agent.close()  # the agent lets go; the tab stays open on the link's minutes until the link is turned off
        after = find_tab(tab["id"])
        sess = after.get("session")
        step("agent disconnects", saved_page=sess["pages"][sess["active"]]["url"] if sess else None, driver=label(after.get("driver")))

        # 4. The owner turns the link off, which ends the tab's browser and keeps where it was.
        status, _ = call("DELETE", f"/v1/me/private-tabs/{tab['id']}/shares/{link['id']}")
        off = find_tab(tab["id"])
        step("owner turns the link off", status=status, driver=label(off.get("driver")), resume_url=off["resume_url"], links_left=len(off["shares"]))

        # 5. The owner reopens it from code (what MCP open_private_tab does): the tab's launch options, a session with them.
        t = time.time()
        opts = call("POST", f"/v1/me/private-tabs/{tab['id']}/launch", {})[1]
        # The link's browser takes a moment to end after the link is turned off: until then the profile is in use (409).
        busy = 0
        while True:
            res = requests.post(f"https://starter.cdpfleet.com/{opts['browser']}/session", headers={"x-api-key": KEY},
                                json={"headless": "new", **opts["launch"]}, timeout=60)  # launch = {profile, proxy}
            if res.status_code != 409 or busy >= 30:
                break
            busy += 1
            time.sleep(1)
        res.raise_for_status()
        owner = p.chromium.connect(res.json()["wsUrl"], headers={"x-api-key": KEY})
        mine = owner.contexts[0] if owner.contexts else owner.new_context()
        p2 = mine.new_page()
        p2.goto(opts["url"])
        step("owner reopens the tab", reopen_ms=round((time.time() - t) * 1000), profile_in_use_retries=busy, browser=opts["browser"],
             url=p2.url, title=p2.title(), proxy=opts["launch"]["proxy"])
        p2.goto(START)
        step("owner reads the cookies", cookies=cookies(p2))
        owner.close()
        call("DELETE", f"/v1/me/private-tabs/{tab['id']}/driver")
finally:
    # 6. Delete the tab and its profile.
    status, _ = call("DELETE", f"/v1/me/private-tabs/{tab['id']}")
    step("delete the tab", status=status)
out["cookie_value"] = COOKIE
out["total_s"] = at()
print(json.dumps(out, indent=2, ensure_ascii=False))
