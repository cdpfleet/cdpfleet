# pip install requests
# env: CDPFLEET_API_KEY
# Three how-to guides from one API call each (POST /v1/tools/guide): a browser on the fleet does the steps, takes a
# picture a step with the place framed, and answers with the guide as one HTML file and a PowerPoint. The second guide
# names a link by its text where the page has several with that text; the third gives a selector instead.
import datetime
import json
import os
import re
import time

import requests

KEY = os.environ["CDPFLEET_API_KEY"]
GUIDES = [
    {
        "url": "https://en.wikipedia.org/wiki/Web_browser", "name": "Save a Wikipedia article as a PDF",
        "steps": [
            {"action": "click", "selector": "#vector-page-tools-dropdown-checkbox", "say": "Open the Tools menu"},
            {"action": "click", "text": "Download as PDF"},
            {"action": "wait", "value": 1500},
        ],
    },
    {
        "url": "https://www.python.org/", "name": "Get Python for Windows",
        "steps": [
            {"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
            {"action": "click", "text": "Windows"},
        ],
    },
    {
        "url": "https://www.python.org/", "name": "Get Python for Windows",
        "steps": [
            {"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
            {"action": "click", "selector": 'p a[href="/downloads/windows/"]', "say": 'Under "Looking for Python with a different OS?", click Windows'},
            {"action": "wait", "value": 1000},
        ],
    },
]


def fetch(url):
    r = requests.get(url, timeout=60)
    r.raise_for_status()
    return r.content


guides = []
for g in GUIDES:
    t0 = time.monotonic()
    res = requests.post("https://cdpfleet.com/v1/tools/guide", headers={"x-api-key": KEY}, json=g, timeout=120)
    run = res.json()
    if res.status_code not in (200, 202):
        raise RuntimeError(f"guide {res.status_code} {json.dumps(run)}")
    # A guide that takes longer than 55 s answers 202 "running": ask its run until it's done.
    while run.get("status") == "running":
        run = requests.get(run["status_url"], params={"wait": 55}, headers={"x-api-key": KEY}, timeout=120).json()
    seconds = round(time.monotonic() - t0, 1)
    r = run.get("result") or {}
    files = r.get("files") or {}
    if r.get("failed"):
        failed = {"step": r["failed"]["step"], "error": r["failed"]["error"], "message": r["failed"]["message"]}
    elif r.get("error"):
        failed = {"step": None, "error": r["error"], "message": r.get("message")}
    else:
        failed = None
    out = {
        "name": g["name"], "url": g["url"], "status": run.get("status"), "seconds": seconds,
        "ok": r.get("ok") is True, "failed": failed,
        "steps": [{"n": s["n"], "action": s["action"], "text": s["text"], "framed": bool(s.get("box")), "url": s["url"],
                   "picture_bytes": (files.get(s["picture"]) or {}).get("bytes")} for s in r.get("steps") or []],
        "html": None, "slides": None,
    }
    # The guide as one HTML file: every picture inside it, nothing loaded from elsewhere.
    if "guide" in files:
        raw = fetch(files["guide"]["url"])
        html = raw.decode("utf-8")
        out["html"] = {
            "bytes": len(raw),
            "pictures": len(re.findall(r"<img\b", html)),
            "inline_pictures": len(re.findall(r'src="data:image/', html)),
            "outside_loads": len(re.findall(r'src="https?://', html)),
        }
    # The PowerPoint: a zip with one ppt/slides/slideN.xml per slide.
    if "guide-slides" in files:
        pptx = fetch(files["guide-slides"]["url"])
        names = set(re.findall(r"ppt/slides/slide\d+\.xml", pptx.decode("latin-1")))
        out["slides"] = {"bytes": len(pptx), "zip": pptx[:2] == b"PK", "slides": len(names)}
    guides.append(out)

now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
print(json.dumps({"measured_at": now, "language": "python", "guides": guides}, indent=2, ensure_ascii=False))
