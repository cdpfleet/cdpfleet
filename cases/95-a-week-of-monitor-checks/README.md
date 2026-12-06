# A week of hourly checks: what four monitors actually caught, what they missed, and what it cost

**Easy** · 2026-12-06 · Camoufox · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/a-week-of-monitor-checks)

> Four monitors ran hourly for five days on pages that change at very different rates: a crypto spot price, the euro reference rates, Wikipedia's current events and a GitHub releases page. The program reports what each one checked and caught from the monitors API, what the checks cost from the session history, and runs a fresh monitor live until it sees a change. In five languages.

## The problem

A [monitor](https://cdpfleet.com/docs/monitors) is easy to set up ([case 88](https://cdpfleet.com/docs/cases/monitor-end-to-end) does it end to end), and [two snapshots](https://cdpfleet.com/docs/cases/price-watch) show a change. What you want to know before relying on one is how it behaves over days: how many checks really ran, how often each kind of page changed, what the diffs looked like, what went wrong, and what a week of hourly checks costs. This case left four monitors running from 1 to 6 December 2026 and reads the answer back from the API, including the parts that didn't go to plan.

## What we used, and why

| What | Why |
|---|---|
| `GET /v1/monitors` | Each monitor with its counters: `checks`, `changes`, `last_status`, `last_error`, `last_run_at`, `created_at`. |
| `GET /v1/monitors/{id}/changes` | The change history, newest first, up to 200 a page with `next_cursor` (`?cursor=` for the next page). Each change has `at`, `added`/`removed` line counts and a diff preview. |
| `GET /v1/me/sessions?from=…&to=…&limit=1000` | Each check is a `function:scrape` session in the account's history, with its start, end, weight and `end_reason`, so a week of checks can be counted and costed. |
| `POST /v1/monitors`, `POST …/run`, `DELETE` | The live part: a fresh monitor on the BTC spot price, checked by hand until it reports `changed`, then deleted in a `finally` block. |

## How it works

1. List the account's monitors and, for each, read every recorded change (paging through `/changes`): changes per day, the first and the last change, the counters and the last error.
2. Read the account's sessions since the oldest monitor was created and add up the `function:scrape` ones: how many ran, how they ended, thread-seconds in total and per check.
3. Create a monitor on a page that moves, trigger checks with `POST …/run` until one reports `changed` (at most 4), read its change, delete it and check it is gone.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-06):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| What | Result | Measured |
|---|---|---|
| github.com (a.Link--primary) | 122 checks over 119.4 h, 1 changes (1 per day); last: 2026-12-01 20:05 UTC → v1.65.2; last error none | 2026-12-06 |
| en.wikipedia.org (.current-events) | 123 checks over 119.5 h, 53 changes (7, 13, 12, 13, 7, 1 per day); last: 2026-12-06 01:36 UTC → December 6, 2026 (Sunday); last error none | 2026-12-06 |
| api.frankfurter.dev | 123 checks over 119.3 h, 4 changes (1, 1, 1, 1 per day); last: 2026-12-04 15:21 UTC → {"amount":1.0,"base":"EUR","date":"2026-12-04","rates":{"CHF":0.9223,"GBP":0.83413,"JPY":173.95,"USD":1.0801}}; last error none | 2026-12-06 |
| api.coinbase.com | 123 checks over 119.5 h, 111 changes (19, 23, 19, 24, 24, 2 per day); last: 2026-12-06 01:32 UTC → {"data":{"amount":"43603.235","base":"BTC","currency":"USD"}}; last error none | 2026-12-06 |
| Cost | 464 scrape sessions (function_ok 429, function_timeout 13, function_error 22), 3942 thread-seconds, 8.5 per check | 2026-12-06 |
| Live check | create 201; #1 baseline in 3.2 s, #2 changed in 3.2 s; 1 change: {"data":{"amount":"00000.000","base":"BTC","currency":"USD"}}; DELETE 200, then GET 404 | 2026-12-06 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **Each page changed at its own pace, and the monitors caught it.** Over 119 hours of hourly checks (1–6 December 2026): the BTC spot price changed on 111 of 123 checks (19–24 a day), Wikipedia's current-events block 53 times (7–13 a day, a new day's heading at midnight UTC), the euro reference rates 4 times, at 15:05–15:21 UTC on 1–4 December (the ECB publishes around 16:00 CET; Friday the 5th's rates hadn't appeared by the last check, 01:21 UTC on the 6th), and the Playwright releases page once, when v1.65.2 came out on 1 December.
- **The diffs say what moved.** A change's preview is a unified diff; the program keeps the added lines. The rates changed as a whole new day's JSON (`"date":"2026-12-04"` and four new rates), the release page as one new title (`v1.65.2`), the spot price as one new amount. Over the five days it fell from 60,230 to 43,603 USD — the monitor just recorded it.
- **A week of checks wasn't a clean 4 × 120.** The four monitors counted 491 checks. 464 of them ran a browser (a `function:scrape` session); the other 27 were refused before a browser started: about 5 hours on 1–2 December when the measuring account's test plan had lapsed (`403 no_plan` on every check until it was renewed), and a few `429 threads_exceeded` while the four monitors were briefly lined up in the same minute on a 2-thread plan. Of the 464 scrapes, 429 ended `function_ok`, 22 `function_error` and 13 `function_timeout` (Frankfurter once answered `408 page_timeout`).
- **The API keeps changes, not every check.** `/changes` lists each change with its diff, but a failed or unchanged check leaves only the counters and the latest `last_error`. To know which checks failed, read the session history (`end_reason` per scrape) — or keep your own log from webhooks.
- **Spread monitors out on a small plan.** Each check needs a thread for a few seconds. Monitors created together check together, so on a 2-thread plan the third and fourth were refused with `429` at the same minute. A manual `POST …/run` resets that monitor's schedule to an hour later; we used that to stagger them five minutes apart, and the 429s stopped.
- **A week of hourly checks cost about an hour of browser time.** 464 scrapes came to 3,942 thread-seconds — 8.5 per check, about 66 thread-minutes for four monitors over five days. On a shared plan that is a small part of one thread's daily allowance.
- **Checked live in each language.** A fresh monitor on the spot price reported `baseline` on the first `POST …/run` and `changed` within four checks, each check 2.6–8.5 s from the run request, and `DELETE` left a `404`.
