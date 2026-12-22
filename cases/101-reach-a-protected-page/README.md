# Reach a protected page, attempt by attempt

**Medium** · 2026-12-22 · Camoufox, Google Chrome, Patchright · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/reach-a-protected-page)

> Four public listing pages that turned a plain headless Chrome away on 2026-12-22 — DataDome, Cloudflare and HUMAN — reached with the Reach a protected page tool: which browser setup got through, on which attempt, in how many seconds and megabytes, and whether the order it had learned from earlier runs got through first. Then the result reused in your own Playwright session, in Node.js, Python, Java, C# and Go.

## The problem

Some public pages — a marketplace search, a distributor's category page — answer a plain automated browser with a block page: HTTP 403 or 429 and a DataDome, Cloudflare or HUMAN wall. Whether a browser gets through depends on the browser, the identity it shows, the IP it comes from and the moment, and finding a combination that works by hand means many tries. [Reach a protected page](https://cdpfleet.com/tools/checks/reach-page) does that search for you: it tries its browser setups one after another, each in a fresh session on a fresh residential IP, until one gets the real page; it remembers per site which setups got through, so the next run starts with them; and it hands back how it got in, so your own code can carry on in the same browser. Our browsers go through bot checks like any visitor: the tool never solves a CAPTCHA, and a page that only a person can get past counts as blocked. This case measures it on four public pages, one at a time, and reports what happened, dated.

## What we used, and why

| What | Why |
|---|---|
| `POST https://cdpfleet.com/v1/tools/reach-page` `{"url", "country": "us", "max_attempts", "expect": {"text"}}` | The tool. A run takes minutes, so the first answer is usually `202` with a `run_id`; `GET /v1/tools/runs/{run_id}?wait=50` until it is done. `expect` is what the real page must say (here the search words or "Resistor"), so a page of the site that isn't the one asked for counts as `wrong_page`. Paid plans; the programs use our dedicated measuring account's key. |
| `result.order`, `result.learned` | The order the setups were tried in this run, and whether what the tool remembered of the site changed it. A setup that got through on a site goes first there next time. |
| `result.attempts[]` | Every attempt: the setup, `reached` / `blocked` / `wrong_page` / `error`, where (the homepage warm-up or the page itself), the HTTP status, the wall it met (`block.vendor`, `block.kind`), seconds, and which protection the reached page carries (`protected_by`). |
| `result.resi_mb` | Residential megabytes of the whole account while the run went (all its sessions), as metered: an upper bound for the run itself. |
| `result.reuse` `{browser, launch, context, expires_at}` and `result.cookies` | How to carry on: `POST https://starter.cdpfleet.com/<browser>/session` with `launch` (the same headful launch options and the same sticky residential exit, as a proxy token), a context with `context` (Chromium setups: locale, timezone, screen) and `storageState: result.cookies` (the site's clearance cookies), then the page. Valid while that sticky IP lives, 30 minutes from the attempt. |
| MCP `reach_page` (once, not per language) | The same tool for an AI assistant connected to the hosted MCP server, `https://cdpfleet.com/mcp`: asked in plain words, the assistant calls `reach_page {url, country, max_attempts}` and answers with every attempt, the screenshot and how to keep using the access. A run that takes longer answers with its `run_id`, and `page_tool_status` reads it. |
| `POST https://starter.cdpfleet.com/chrome/session` `{"headless": "new"}` | The plain control: a headless Chrome of ours on the plan's own exit, straight to the page, no warm-up. |

## How it works

1. Once, one site at a time: open each of the four pages in a plain headless Chrome and record what came back.
2. Once, one site at a time: run Reach a protected page on each (US, up to 8 attempts) with the order it had learned from its runs on 2026-12-18 to 12-21, and record every attempt.
3. In each of the five languages: the marketplace search in a plain headless Chrome, then Reach a protected page on it (up to 6 attempts).
4. Then a session of your own from what the run handed back — the same browser, launch options and sticky IP, the cookies — opens the page again (once more on the same IP if the first try meets a network error).
5. Once: the MCP tool an AI assistant would call, `reach_page`, on the distributor's filter page through the hosted MCP server.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-22):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_DEDICATED_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Run | Page | What happened | Seconds | Resi MB | Measured |
|---|---|---|---|---|---|
| once · plain headless Chrome | Etsy, a marketplace search: etsy.com/search?q=desk%20lamp | HTTP 403, DataDome block page (0 characters of text) | 15 | — | 2026-12-22T02:09:51.658Z |
| once · plain headless Chrome | DigiKey, a resistor filter page: digikey.com/en/products/filter/chip-resistor-surface-mount/52 | HTTP 403, Cloudflare challenge page (263 characters of text) | 12 | — | 2026-12-22T02:10:06.200Z |
| once · plain headless Chrome | Mouser, a resistor category page: mouser.com/c/passive-components/resistors/ | HTTP 403, HUMAN (PerimeterX) "Access to this page has been denied" (898 characters of text) | 14 | — | 2026-12-22T02:10:17.977Z |
| once · plain headless Chrome | Wayfair, a furniture search: wayfair.com/keyword.php?keyword=desk | HTTP 429, HUMAN (PerimeterX) press-and-hold check (128 characters of text) | 14 | — | 2026-12-22T02:10:31.549Z |
| once · Reach a protected page | Etsy, a marketplace search: etsy.com/search?q=desk%20lamp | reached on attempt 1 — "Desk lamp - Etsy"; tried first: Camoufox as Windows, warmed up (learned); 20 cookies handed back | 74 | 0.03 | 2026-12-22T02:03:09.033Z |
| · attempt 1 |  | Camoufox as Windows, warmed up: reached, HTTP 200, 74 s (the page carries DataDome) | 74 |  | 2026-12-22T02:03:09.033Z |
| once · Reach a protected page | DigiKey, a resistor filter page: digikey.com/en/products/filter/chip-resistor-surface-mount/52 | reached on attempt 1 — "Chip Resistor - Surface Mount \| Resistors \| DigiKey"; tried first: Camoufox as Windows, warmed up (learned); 50 cookies handed back | 78 | 14.5 | 2026-12-22T02:04:23.592Z |
| · attempt 1 |  | Camoufox as Windows, warmed up: reached, HTTP 200, 77 s (the page carries Cloudflare) | 77 |  | 2026-12-22T02:04:23.592Z |
| once · Reach a protected page | Mouser, a resistor category page: mouser.com/c/passive-components/resistors/ | reached on attempt 1 — "Resistors – Mouser"; tried first: Camoufox as macOS, warmed up (learned); 84 cookies handed back | 58 | 6.49 | 2026-12-22T02:05:41.615Z |
| · attempt 1 |  | Camoufox as macOS, warmed up: reached, HTTP 200, 58 s (the page carries DataDome, Akamai) | 58 |  | 2026-12-22T02:05:41.615Z |
| once · Reach a protected page | Wayfair, a furniture search: wayfair.com/keyword.php?keyword=desk | reached on attempt 2 — "Desks \| Computer Furniture Desk & Desks For An Office"; tried first: Camoufox as macOS, warmed up (learned); 50 cookies handed back | 91 | 8.01 | 2026-12-22T02:06:39.795Z |
| · attempt 1 |  | Camoufox as macOS, warmed up: error at the homepage, 14 s | 14 |  | 2026-12-22T02:06:39.795Z |
| · attempt 2 |  | Camoufox as macOS, warmed up: reached, HTTP 200, 77 s (the page carries DataDome, HUMAN (PerimeterX), Cloudflare) | 77 |  | 2026-12-22T02:06:39.795Z |
| once · MCP reach_page | DigiKey, a resistor filter page: digikey.com/en/products/filter/chip-resistor-surface-mount/52 | Reached https://www.digikey.com/en/products/filter/chip-resistor-surface-mount/52 (HTTP 200, "Chip Resistor - Surface Mount \| Resistors \| DigiKey"): reached, 1 attempts in 99 s. Residential traffic 6.63 MB (whole account while it ran). · - camoufox_warm (camoufox): reached at target, HTTP 200, 99 s | 100 | 6.63 | 2026-12-22T02:26:25.273Z |
| node · plain headless Chrome | Etsy, a marketplace search | HTTP 403, 0 characters, "etsy.com" | 10.6 | — | 2026-12-22T02:39:16.191Z |
| node · Reach a protected page | Etsy, a marketplace search | reached on attempt 1 with Camoufox as Windows, warmed up; Camoufox as Windows, warmed up reached | 68 | 6.21 | 2026-12-22T02:39:16.191Z |
| node · your own session from reuse, try 1 | Etsy, a marketplace search | camoufox: no answer, 0 characters, "Warning: Security Risk" — page.goto: SSL_ERROR_UNKNOWN | 20 | — | 2026-12-22T02:39:16.191Z |
| node · your own session from reuse, try 2 | Etsy, a marketplace search | camoufox: HTTP 200, 16170 characters, "Desk lamp - Etsy" | 15.1 | — | 2026-12-22T02:39:16.191Z |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **A plain headless Chrome was turned away on all four.** On 2026-12-22: Etsy HTTP 403, DataDome block page (0 characters of text); DigiKey HTTP 403, Cloudflare challenge page (263 characters of text); Mouser HTTP 403, HUMAN (PerimeterX) "Access to this page has been denied" (898 characters of text); Wayfair HTTP 429, HUMAN (PerimeterX) press-and-hold check (128 characters of text).
- **The learned order got through on the first setup it tried, on every site.** Etsy: Camoufox as Windows, warmed up, attempt 1, 74 s; DigiKey: Camoufox as Windows, warmed up, attempt 1, 78 s; Mouser: Camoufox as macOS, warmed up, attempt 1, 58 s; Wayfair: Camoufox as macOS, warmed up, attempt 2, 91 s. On Wayfair the first IP failed at the homepage with a network error and the same setup was tried again on a new IP (it counts as an attempt). Each started with what had worked there before (record before tonight, reached/tried): Etsy — Patchright, desktop, warmed up 0/2; Camoufox as Windows, warmed up 5/6; Chrome, desktop, warmed up 3/4; Edge as Windows, full HD, warmed up 0/1; Camoufox as Windows, in through the site's links or search box 1/1. DigiKey — Camoufox as Windows, warmed up 1/1. Mouser — Camoufox as Windows, warmed up 0/1; Patchright, desktop, warmed up 0/1; Chrome, desktop, warmed up 0/1; Camoufox as Windows, in through the site's links or search box 0/1; Camoufox as macOS, warmed up 2/2. Wayfair — Camoufox as Windows, warmed up 0/2; Patchright, desktop, warmed up 0/2; Chrome, desktop, warmed up 0/1; Camoufox as macOS, warmed up 1/1.
- **What it learned was mostly Camoufox.** On these four sites, the Chromium-based setups had been refused on every try except Chrome on Etsy; Camoufox as Windows and as macOS had got through. That is a dated snapshot on these sites, not a ranking of browsers: bot checks score the IP and the moment as well as the browser, and in the earlier runs the same setup passed on one exit and was refused on the next.
- **Megabytes vary more than attempts.** One reach used 0.03 MB (Etsy), 14.5 MB (DigiKey), 6.49 MB (Mouser), 8.01 MB (Wayfair) of residential traffic, counted for the whole account while it ran. Metering trails by about a minute, so a short run can read low (the 0.03 MB is one of those). A page that loads lots of images and scripts costs more, however few attempts it takes: budget by the page, not by the attempts.
- **What it hands back works in your own code.** In 5 of 5 languages a session started with `reuse.launch` (the same browser and sticky IP) and the run's cookies opened the marketplace search again with HTTP 200 and its results, 13–23 s after the launch, without another reach. In 2 languages the first try on the sticky IP failed (SSL_ERROR_UNKNOWN) and the second worked: a residential exit drops a connection now and then, so try again on the same token before paying for a new reach. If the second try fails too, run a new reach: it starts again with the setup that just worked. In the java run the reach itself took 2 attempts: Camoufox as Windows, warmed up error, then Camoufox as Windows, warmed up reached.
- **From an AI assistant, the same in one sentence.** For a request like *"Get a real browser to https://www.digikey.com/en/products/filter/chip-resistor-surface-mount/52 from the US, try up to 5 setups, and tell me which one got through and on which attempt."*, an assistant on the hosted MCP server calls `reach_page`. Called there directly on 2026-12-22, the tool answered *Reached the page (HTTP 200, "Chip Resistor - Surface Mount | Resistors | DigiKey"): reached, 1 attempts in 99 s. Residential traffic 6.63 MB (whole account while it ran).*, with the attempt line *camoufox_warm (camoufox): reached at target, HTTP 200, 99 s*.
