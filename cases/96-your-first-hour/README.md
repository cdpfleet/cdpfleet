# Your first hour with cdpfleet: the published snippets, copied as they are and timed

**Easy** · 2026-12-11 · Chromium · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/your-first-hour)

> From an API key to a first page, a screenshot and scraped data, by copying the code on /docs/start and the Functions pages without changing it. Each call timed, in Node.js, Python, Java, C# and Go — and what a newcomer has to know that the snippets don't say.

## The problem

Docs are only as good as the first copy-paste. A newcomer with a fresh API key opens [Start here](https://cdpfleet.com/docs/start), copies the snippet for their language and expects it to run; then they want a screenshot and some data from a page, and copy those snippets from the [Functions](https://cdpfleet.com/docs/functions) pages. This case does exactly that, in all five languages, without editing the published code — and times every call, so you know what the first hour actually looks like.

## What we used, and why

| What | Why |
|---|---|
| `POST https://starter.cdpfleet.com/chromium/session` `{"headless": "new"}` | The /docs/start snippet: launch a headless Chromium with no proxy (the plan's included proxy is used), get its `wsUrl`. |
| `chromium.connect(wsUrl, {headers: {x-api-key}})` | Connect Playwright 1.60 to the remote browser, open example.com, print its title, close — closing ends the session and its billing. |
| `POST /v1/functions/screenshot` `{url, country: "de", full_page: true}` | The screenshot page's snippet: a full-page PNG rendered through a German exit, no browser code at all. |
| `POST /v1/functions/scrape` with `formats` and `extract` | The scrape page's snippet: books.toscrape.com as Markdown and links, plus `h1` and every `.price_color` extracted to JSON. |

## How it works

1. Launch a Chromium session with the /docs/start request and time it.
2. Connect, open https://example.com, read the title and close the browser — each timed.
3. Take a full-page screenshot of example.com with the screenshot Function, as published.
4. Scrape books.toscrape.com with the scrape Function, as published: Markdown, links, the `h1` and all prices.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-11):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY`, `CDPFLEET_DEDICATED_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Step | Result | Measured |
|---|---|---|
| Launch (POST /chromium/session) | 0.4 s | 2026-12-11T02:04:06.181Z |
| Connect | 0.1 s | 2026-12-11T02:04:06.181Z |
| Open example.com | 7.7 s | 2026-12-11T02:04:06.181Z |
| Close | 0.0 s | 2026-12-11T02:04:06.181Z |
| First page, in total | 8.3 s | 2026-12-11T02:04:06.181Z |
| Screenshot (Function) | 4.6 s · 59142 bytes PNG | 2026-12-11T02:04:06.181Z |
| Scrape (Function) | 8.6 s · "All products" · 20 prices | 2026-12-11T02:04:06.181Z |
| All three | 21.4 s | 2026-12-11T02:04:06.181Z |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **Every published snippet ran unchanged in all five languages** — the only edit was the name of the variable holding the key. Each program printed `Example Domain`, got a real full-page PNG (59 KB) and the page's `h1` (`All products`) with its 20 prices (`£51.77` first), plus 13k characters of Markdown and 73 links.
- **A first page in 3 to 8 seconds, all three results in 15 to 21.** Measured on 11 December 2026: the launch call answered in 0.3–0.9 s and connecting took 0.1–0.2 s; most of the first page is the page load itself (2.2–7.7 s for example.com through the plan's included proxy). The screenshot took 3.5–4.9 s and the scrape 5.4–10.5 s, each starting and closing its own browser.
- **`browser.close()` ends the session**, and returns in milliseconds. That's what stops the billing; nothing else needs cleaning up. (On dedicated plans with `keep_alive`, closing only disconnects — end the session with `DELETE /v1/me/threads/{id}`.)
- **What the snippets assume you know:** Go needs the Playwright 1.60 driver built once from npm (the snippet's comment shows how — the one step that isn't copy-paste); Java needs Gson next to Playwright; and a Function answers `429` when your threads are busy — wait the `Retry-After` seconds and send it again.
- **One comment fixed on the way:** the Go snippet said `Install` "fetches only the Playwright driver, once", which contradicted its own setup note (playwright-go can't download the 1.60.0 driver). It now says `Install` only checks the driver at `PLAYWRIGHT_DRIVER_PATH`.
