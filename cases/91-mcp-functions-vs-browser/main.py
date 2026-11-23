# pip install mcp==2.3.0 requests
# env: CDPFLEET_API_KEY, PROXY_URL
import asyncio
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone

import requests
from mcp import ClientSession
from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client

MCP = "https://cdpfleet.com/mcp"
API = "https://cdpfleet.com"
KEY = os.environ["CDPFLEET_API_KEY"]
PROXY = os.environ["PROXY_URL"]
SINCE = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()

# The same two reads both ways: the page as text, plus a few values picked by CSS selector.
TARGETS = [
    {"name": "book", "url": "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html",
     "pick": {"title": "h1", "price": ".price_color", "stock": ".availability"}},
    {"name": "wikipedia", "url": "https://en.wikipedia.org/wiki/Web_scraping",
     "pick": {"title": "h1", "updated": "#footer-info-lastmod"}},
]


def pick_in(pick):
    """evaluate calls an arrow function given as text."""
    fields = ", ".join(f"{k}: q({json.dumps(s)})" for k, s in pick.items())
    return f"() => {{ const q = (s) => document.querySelector(s)?.textContent.trim() ?? null; return {{ {fields} }}; }}"


def ms(t):
    return round((time.monotonic() - t) * 1000)


def parse(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


class Connection:
    """One MCP session over Streamable HTTP; a script authenticates with its API key as a bearer token."""

    def __init__(self):
        self.session_id = None

    async def __aenter__(self):
        http = create_mcp_http_client(headers={"authorization": f"Bearer {KEY}"})

        async def remember(response):  # the server's MCP session id, from its response header
            self.session_id = response.headers.get("mcp-session-id") or self.session_id

        http.event_hooks["response"].append(remember)
        self._http = http
        self._streams = streamable_http_client(MCP, http_client=http, terminate_on_close=True)
        read, write = await self._streams.__aenter__()
        self._session = ClientSession(read, write)
        self.client = await self._session.__aenter__()
        await self.client.initialize()
        return self

    async def __aexit__(self, *exc):
        await self._session.__aexit__(*exc)
        await self._streams.__aexit__(*exc)
        await self._http.aclose()


async def call(client, log, name, args=None):
    t = time.monotonic()
    r = await client.call_tool(name, args or {})
    text = "\n".join(c.text for c in r.content if c.type == "text")
    log.append({"tool": name, "ms": ms(t), "error": bool(r.is_error)})
    return text, bool(r.is_error)


async def retried(client, log, name, args):
    """A shared proxy drops the odd connection: one retry of a failed page load."""
    text, err = await call(client, log, name, args)
    return await call(client, log, name, args) if err else (text, err)


def thread_seconds(s):
    return round((parse(s["ended_at"]) - parse(s["started_at"])).total_seconds() * s["weight"], 1)


async def history(match):
    """The account's history: a Function call is a "function:scrape" record, a browser its own session.
    Billed thread-seconds = (ended_at - started_at) × weight."""
    for _ in range(30):
        r = await asyncio.to_thread(requests.get, f"{API}/v1/me/sessions", params={"from": SINCE, "limit": 200},
                                    headers={"x-api-key": KEY}, timeout=30)
        found = [s for s in r.json().get("sessions", []) if match(s)]
        if found and all(s["ended_at"] for s in found):
            return [{"engine": s["engine"], "weight": s["weight"], "thread_seconds": thread_seconds(s)} for s in found]
        await asyncio.sleep(2)
    return []


def total(records):
    return round(sum(r["thread_seconds"] for r in records), 1)


# ---- 1. Functions: one scrape call per page, no browser to drive.
async def functions():
    log, reads = [], []
    async with Connection() as c:
        start = datetime.now(timezone.utc)
        t = time.monotonic()
        for tg in TARGETS:
            text, _ = await retried(c.client, log, "scrape", {"url": tg["url"], "formats": ["markdown"], "extract": tg["pick"]})
            # "200 <url>\n\nextract: {…}\n\n--- markdown ---\n…"
            m = re.search(r"extract: (\{[\s\S]*?\n\})", text)
            parts = text.split("--- markdown ---\n", 1)
            reads.append({"page": tg["name"], "status": text.split(" ")[0], "picked": json.loads(m[1]) if m else None,
                          "text_chars": len(parts[1]) if len(parts) > 1 else 0})
        wall = ms(t)
        end = datetime.now(timezone.utc)
    billed = await history(lambda s: s["engine"] == "function:scrape"
                           and start - timedelta(seconds=1) <= parse(s["started_at"]) <= end)
    return {"reads": reads, "wall_ms": wall, "records": len(billed), "thread_seconds": total(billed), "calls": log}


# ---- 2. Driving a browser: launch, then navigate + evaluate + snapshot per page, then close.
# pause stands in for the model thinking between tool calls; the browser is billed meanwhile.
async def browser(pause_ms):
    log, reads = [], []
    pause = pause_ms / 1000
    async with Connection() as c:
        t = time.monotonic()
        launched, _ = await call(c.client, log, "launch_browser", {"browser": "chromium", "headless": True, "proxy": PROXY, "record": False})
        sid = re.search(r"session ([0-9a-f-]{36})", launched)
        session_id = sid[1] if sid else None
        for tg in TARGETS:
            await asyncio.sleep(pause)
            nav, _ = await retried(c.client, log, "navigate", {"url": tg["url"]})
            await asyncio.sleep(pause)
            picked = json.loads((await call(c.client, log, "evaluate", {"expression": pick_in(tg["pick"])}))[0])
            await asyncio.sleep(pause)
            snap, _ = await call(c.client, log, "snapshot")
            reads.append({"page": tg["name"], "status": nav.split(" ")[0], "picked": picked, "text_chars": len(snap)})
        await asyncio.sleep(pause)
        closed = (await call(c.client, log, "close_browser"))[0].startswith(f"Session {session_id} ended")
        wall = ms(t)
    billed = await history(lambda s: s["session_id"] == session_id)
    return {"pause_ms": pause_ms, "session_id": session_id, "launched": launched.split(". ")[0], "closed": closed,
            "reads": reads, "wall_ms": wall, "engine": billed[0]["engine"] if billed else None,
            "weight": billed[0]["weight"] if billed else None, "thread_seconds": total(billed), "calls": log}


# ---- 3. Two agents on one key, each in its own MCP session, each with its own named browser.
async def agent(c, name, url):
    log = []
    launched, _ = await call(c.client, log, "launch_browser",
                             {"browser": "chromium", "headless": True, "proxy": PROXY, "record": False, "browser_name": name})
    sid = re.search(r"session ([0-9a-f-]{36})", launched)
    await retried(c.client, log, "navigate", {"url": url, "browser_name": name})
    seen = json.loads((await call(c.client, log, "evaluate",
                                  {"expression": "({ url: location.href, title: document.title })", "browser_name": name}))[0])
    return {"browser_name": name, "as_named": f'as "{name}"' in launched, "session_id": sid[1] if sid else None,
            "seen": seen, "calls": log}


async def named():
    async with Connection() as ca, Connection() as cb:
        a, b = await asyncio.gather(agent(ca, "research", TARGETS[0]["url"]), agent(cb, "checkout", TARGETS[1]["url"]))
        # Without browser_name, a tool drives "default" — which neither agent launched.
        text, err = await call(cb.client, b["calls"], "navigate", {"url": TARGETS[0]["url"]})
        during = json.loads((await call(ca.client, a["calls"], "account"))[0])["live_sessions"]
        closed = {}
        for c, x in ((ca, a), (cb, b)):
            out, _ = await call(c.client, x["calls"], "close_browser", {"browser_name": x["browser_name"]})
            closed[x["browser_name"]] = out.startswith(f"Session {x['session_id']} ended")
        # The live count follows the router's view of the key: read it until both are gone (up to 15 s).
        closed_at = time.monotonic()
        after = None
        for _ in range(15):
            after = json.loads((await call(ca.client, a["calls"], "account"))[0])["live_sessions"]
            if after == 0:
                break
            await asyncio.sleep(1)
        zero_after = ms(closed_at) if after == 0 else None
        mcp_sessions = {ca.session_id, cb.session_id}
    billed = {}
    for x in (a, b):
        billed[x["browser_name"]] = total(await history(lambda s, i=x["session_id"]: s["session_id"] == i))
    return {
        "agents": [a, b],
        "distinct_mcp_sessions": len(mcp_sessions),
        "distinct_browser_sessions": len({a["session_id"], b["session_id"]}),
        "unnamed": {"error": err, "text": text.split("\n")[0]},
        "live_sessions_during": during,
        "closed": closed,
        "live_sessions_after": after,
        "live_zero_after_ms": zero_after,
        "thread_seconds": billed,
    }


async def main():
    fns = await functions()
    fast = await browser(0)
    paced = await browser(3000)
    two = await named()
    print(json.dumps({"language": "python", "functions": fns, "browser": fast, "browser_paced": paced, "named": two,
                      "measured_at": time.strftime("%Y-%m-%d", time.gmtime())}, indent=2, ensure_ascii=False))


asyncio.run(main())
