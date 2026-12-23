# Monitor a page that turns bots away

**Easy** · 2026-12-23 · Camoufox, Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/monitor-a-page-that-turns-bots-away)

> A marketplace search that a plain page monitor couldn't read, watched by a plain monitor and by one with Best coverage on 2026-12-23: what each check said, how long it took, the residential megabytes it used, which browser setup got in (the new `last_coverage`), whether the setup it learned stayed first, and what a change looks like in the history. In Node.js, Python, Java, C# and Go.

## The problem

A page monitor loads a page on a schedule and tells you what changed. That works until the page answers the monitor with a block page: then every check is an error, or worse, a "change" to the block page. With `"browser": "best"` (Best coverage, dedicated plans of 2+ threads), each check first reaches the page the way [Reach a protected page](https://cdpfleet.com/tools/checks/reach-page) does — real browser setups, one after another, each on a fresh residential IP, starting with the ones that got through on that site before — and then reads it in the setup that got in. Our browsers go through bot checks like any visitor: nothing solves a CAPTCHA, and a page only a person can pass is an error. Since 2026-12-23 the monitor also says how its last check got in: `last_coverage`. This case runs both kinds of monitor on the same public page, one check at a time, and reports what happened, dated.

## What we used, and why

| What | Why |
|---|---|
| `POST https://cdpfleet.com/v1/monitors` `{"url", "format": "text", "every": "1h"}` | A plain page monitor: each check reads the page with the Functions service's browser and compares its text with the last check's. A new monitor checks right away. |
| `… "browser": "best"` | The same with Best coverage: each check reaches the page through the reach setups first. Dedicated plans of 2+ threads; other plans get `403 best_coverage_not_available`. |
| `GET /v1/monitors/{id}` | `last_status` (`baseline`, `unchanged`, `changed`, `error`), `last_error`, `checks`, `changes`, and on a Best monitor `last_coverage`: `{recipe, name, engine, attempt, attempts[], tried_first, learned, reach_seconds}` — which setup got in, on which attempt, every attempt, the setup it tried first and whether that came from what it learned on the site. |
| `POST /v1/monitors/{id}/run` | Check now instead of waiting for the schedule (the case uses it to space the checks 15 minutes apart). |
| `GET /v1/monitors/{id}/changes` and `…/changes/{change_id}` | The history: each change with lines added and removed, and its diff. |
| `GET /v1/me/proxy-balance` `used_today` | Residential bytes the account used today, per tier: read before and 90 s after each check (metering trails), so the megabytes are the whole account's in that window, an upper bound for the check. |
| MCP `create_monitor {…, "browser": "best"}`, `list_monitors` | The same for an AI assistant on the hosted MCP server; `list_monitors` says which setup the last check got in with. |

## How it works

1. Once: make a plain monitor and a Best monitor on the same marketplace search (text, every hour; the Best one paused until its turn).
2. Once: check the plain one, then the Best one, one after the other; three rounds 15 minutes apart. Per check: the status, the error, seconds from asking to the answer, residential megabytes, and `last_coverage`.
3. Once: read each monitor's change history, then delete both.
4. In each of the five languages: make a plain monitor, wait for its first check, delete it; then the same with `"browser": "best"`.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-23):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_DEDICATED_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Run | Check | What happened | Seconds | Resi MB | Measured |
|---|---|---|---|---|---|
| once · plain monitor | round 1 | error: The operation was aborted due to timeout | 60 | 6.73 | 2026-12-23T02:12:47.923Z |
| once · Best monitor | round 1 | baseline — got in with Camoufox as Windows, warmed up on attempt 2 (the first it tried, from what it had learned on the site); Camoufox as Windows, warmed up: a network error at the homepage, 8 s → Camoufox as Windows, warmed up: reached (HTTP 200), 50 s | 81 | 9.72 | 2026-12-23T02:15:38.414Z |
| once · plain monitor | round 2 | error: The operation was aborted due to timeout | 50 | 0 | 2026-12-23T02:33:08.294Z |
| once · Best monitor | round 2 | changed — got in with Chrome, desktop, warmed up on attempt 3 (tried first: Camoufox as Windows, warmed up, from what it had learned on the site); Camoufox as Windows, warmed up: a network error (HTTP 200), 117 s → Camoufox as Windows, warmed up: got through, then the page load failed (HTTP 200), 64 s → Chrome, desktop, warmed up: reached (HTTP 200), 57 s | 282 | 16.09 | 2026-12-23T02:39:18.317Z |
| once · plain monitor | round 3 | error: The operation was aborted due to timeout | 50 | 0 | 2026-12-23T02:56:41.466Z |
| once · Best monitor | round 3 | changed — got in with Camoufox as Windows, warmed up on attempt 1 (the first it tried, from what it had learned on the site); Camoufox as Windows, warmed up: reached (HTTP 200), 61 s | 91 | 7.51 | 2026-12-23T02:59:38.350Z |
| once · Best monitor history | change 1 | +369 −386 lines: -Fandoms · -Globe Bedside Lamp, Japandi Table Light, Minimalist Orb Lamp, Warm Ambient Lighting · -Ad・By AmbientLightingCo · -Ad from shop AmbientLightingCo |  |  | — |
| once · Best monitor history | change 2 | +346 −351 lines: -Axis Solid Brass Table Lamp \| Minimalist Desk Lamp \| Modern Metal Drum Shade \| Mid Century Modern Bedside Light \| Luxury Office Lighting · -Ad・By WorldsOfDecor · -Ad from shop WorldsOfDecor · -Sale Price $154.94 |  |  | — |
| node · plain monitor | first | error: The operation was aborted due to timeout | 71 | — | 2026-12-23T03:01:24.415Z |
| node · Best monitor | first | baseline — got in with Camoufox as Windows, warmed up on attempt 1 (the first it tried, from what it had learned on the site) | 101 | — | 2026-12-23T03:01:24.415Z |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **The plain monitor couldn't read the page.** On 2026-12-23, 3 plain checks: error: The operation was aborted due to timeout; error: The operation was aborted due to timeout; error: The operation was aborted due to timeout. A plain check waits for the page for its `max_wait` (20 s by default) plus 30 s, then gives up, and that is what each did here. On 2026-12-22 the same search answered a plain headless Chrome with HTTP 403 and a DataDome page ([case 101](https://cdpfleet.com/docs/cases/reach-a-protected-page)). In the five languages too: error.
- **The Best monitor did, 3 of 3 checks.** Check 1: baseline, got in with Camoufox as Windows, warmed up on attempt 2 (the first it tried, from what it had learned on the site), 81 s. Check 2: changed, got in with Chrome, desktop, warmed up on attempt 3 (tried first: Camoufox as Windows, warmed up, from what it had learned on the site), 282 s. Check 3: changed, got in with Camoufox as Windows, warmed up on attempt 1 (the first it tried, from what it had learned on the site), 91 s.
- **The learned setup went first every time and got in on the first attempt in 1 of 3 checks.** It always tried Camoufox as Windows, warmed up first, from what it had learned on the site, but check 1 took 2 attempts (Camoufox as Windows, warmed up: a network error at the homepage, then Camoufox as Windows, warmed up: reached); check 2 took 3 attempts (Camoufox as Windows, warmed up: a network error, then Camoufox as Windows, warmed up: got through, then the page load failed, then Chrome, desktop, warmed up: reached). None of those attempts met a bot wall: they were connections that failed on the residential exit, and a network error tries the same setup again on a fresh IP. A setup that got through and then failed is moved down for that check, which is how Chrome got its turn. The order comes from what Reach a protected page and Best coverage learned on the site in earlier runs ([case 101](https://cdpfleet.com/docs/cases/reach-a-protected-page)), and each check adds to it.
- **What a check costs.** 81–282 s from asking to the answer (69–276 s of it reaching the page), in a headful browser on the plan's own threads (a dedicated plan has no per-second charge), and 7.51–16.09 MB of residential traffic per check, read for the whole account, 33.32 MB for the 3 checks: about $0.017 at $0.5/GB. An hourly Best monitor on this page is 267 MB a day at that rate. The plain checks read 6.73, 0, 0 MB in the same way: a plain monitor uses no residential traffic, so a non-zero reading there is another run of the account landing in that window, which is why these numbers are upper bounds. Budget by the page: one that loads many images and scripts costs more however few attempts it takes.
- **A change in the history is the page's own.** The Best monitor kept 2 changes over the 3 checks (+369 −386, +346 −351): on a search, the listings and their order move between loads, so compare one element (`selector`) or drop what moves (`remove`, `ignore`) when you only care about, say, the first result's price. Because a check that doesn't get in is an `error`, not a snapshot, a block page never shows up as a change.
