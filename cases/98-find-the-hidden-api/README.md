# Find the hidden API behind a page, then skip the page

**Easy** · 2026-12-16 · Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/find-the-hidden-api)

> The Find the hidden API tool on four public pages — an infinite-scroll sandbox, Hacker News search, a Wikipedia page-views dashboard and a Wikipedia article: which response holds the value you see, then the public endpoint meant for that data called directly, with the time and bytes of both ways. In Node.js, Python, Java, C# and Go, plus the MCP prompt that does it.

## The problem

Most pages don't carry their data in the HTML: a script asks a JSON endpoint for it after the page loads. If you find that endpoint you can often skip the page — no browser, no images, no scripts, one small answer. The [Find the hidden API](https://cdpfleet.com/tools/extract/hidden-api) tool loads a page in a real browser, lists every JSON response and the app state the page ships inside itself, and says where a value you see on the page is. This case runs it on four public pages, then calls the endpoint meant for that data directly and measures both ways. Two rules come with it: call only public endpoints that are meant to be used (a documented API, or a site built for scraping practice), and never reuse a key or token you find in a page.

## What we used, and why

| What | Why |
|---|---|
| `POST https://cdpfleet.com/v1/tools/hidden-api` `{"url", "find", "wait_for": 4000}` | The tool through the API, as the dashboard runs it: the page in our shared browser, every XHR and fetch response with its JSON, embedded app state, and `found[]` — where `find` is, by request and JSON path. `wait_for` keeps reading 4 s after the load event: search boxes and dashboards ask for their data late. |
| `POST https://starter.cdpfleet.com/chrome/session` `{"headless": "new"}` | One headless Chrome for the "render the page" side. Every page gets a fresh context (empty cache), loaded one at a time. |
| `request.sizes().responseBodySize` on `requestfinished` | The bytes of every response body as they came over the network (compressed), from the start until the data response had arrived and the load event had fired. |
| A plain HTTPS `GET` with `Accept-Encoding: gzip` | The direct call, from the machine that runs the program: no browser, no proxy, nothing decompressed before the bytes are counted. It sends a `User-Agent` that says who it is, as the Wikimedia APIs ask. |
| MCP: `find_hidden_api { "url": "https://hn.algolia.com/?q=playwright", "find": "playwright", "wait_for": 4000 }` | The same from an assistant connected to `https://cdpfleet.com/mcp`: *"Which request on https://hn.algolia.com/?q=playwright returns the search results? Wait a few seconds after the load."* The answer lists the query request, `$.hits[0].title` and the other places the value is. Without `wait_for` the hosted tool saw only a telemetry call on this page; it takes `wait_for` since this case (2026-12-16). |

## How it works

1. For each page: run Find the hidden API with a value you can see on it, and note which response holds it and at which JSON path.
2. Render the same page in a cloud Chrome and time it until that response (the HTML, for the article) has arrived; add up the response bytes.
3. Call the public endpoint meant for that data with plain HTTP, time it, count its bytes, and read the same value from it.
4. For the dashboard, also try the page's own endpoint without the page, to see whether it is meant for outside use.
5. Print, per page, where the value was, both timings and both byte counts.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-16):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Page | Where the value is (tool) | Tool run | Render the page | Call the endpoint directly | Measured |
|---|---|---|---|---|---|
| infinite-scroll sandbox: quotes.toscrape.com/scroll · find "Einstein" | quotes.toscrape.com/api/quotes, at `$.quotes[0].author.name` (2.9 KB of JSON; 1 JSON responses on the page) · read from it: "Albert Einstein" | 11.8 s | data after 6.4 s, load event 7.2 s · 7 responses, 108 KB | quotes.toscrape.com/api/quotes?… · HTTP 200, 368 ms, 2.9 KB (uncompressed) = "Albert Einstein" | 2026-12-16 |
| site search: hn.algolia.com/?q=playwright · find "playwright" | uj5wyc0l7x-2.algolianet.com/1/indexes/Item_dev/query, at `$.hits[0].title` (47.2 KB of JSON; 3 JSON responses on the page) · read from it: "Tracking supermarket prices with Playwright" | 14.2 s | data after 9.3 s, load event 8.8 s · 11 responses, 2,746 KB | hn.algolia.com/api/v1/search?… · HTTP 200, 364 ms, 28.8 KB (uncompressed) = "Tracking supermarket prices with Playwright" | 2026-12-16 |
| stats dashboard: pageviews.wmcloud.org/?project=en.wikipedia.org&pages=Web_scraping&range=latest-30 · find "Web scraping" | pageviews.wmcloud.org/api/metrics/pageviews/en.wikipedia.org, at `$.pages[0].title` (953 bytes of JSON; 7 JSON responses on the page) · read from it: 66724 | 10.3 s | data after 4.8 s, load event 3.3 s · 38 responses, 539 KB | wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/Web_scraping/daily/20261116/20261215 · HTTP 200, 51 ms, 353 bytes (gzip) = 66724 · the page's own endpoint without the page: HTTP 401 auth_required | 2026-12-16 |
| encyclopedia article: en.wikipedia.org/wiki/Web_scraping · find "Web scraping" | no JSON response or embedded state holds it (0 JSON responses): the value is in the HTML | 12.4 s | data after 4.5 s, load event 26.4 s · 20 responses, 427 KB | en.wikipedia.org/api/rest_v1/page/summary/Web_scraping · HTTP 200, 49 ms, 776 bytes (gzip) = "Web scraping" | 2026-12-16 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **On three of the four pages the value came from one small JSON response.** The quotes sandbox loads them from `/api/quotes?page=1` (2.9 KB), Hacker News search from one Algolia query (47 KB, the first hit's title at `$.hits[0].title`), the page-views dashboard from `/api/metrics/pageviews/…` (953 bytes, the article at `$.pages[0].title`, its 30 daily counts next to it). The Wikipedia article had no JSON at all — 0 JSON responses, nothing embedded: the text is in the HTML, and an empty answer from the tool is the answer "parse the page, or use the site's API".
- **Skipping the page: 12 to 1,500 times fewer bytes, and milliseconds instead of seconds.** Rendering took 5.5–10.5 s until the quotes arrived, 9.3–31.1 s for the search results, 4.8–8.6 s for the page views and 1.3–4.5 s for the article's HTML (its load event came after 4.7–26.4 s), and downloaded 35–108 KB, 2.70–2.75 MB, 539–542 KB and 427–476 KB of response bodies. The direct calls answered in 334–537 ms (quotes and search, which don't compress) and 40–162 ms (the two Wikimedia APIs), with 2.9 KB, 28.8 KB, 353 bytes and 776 bytes (1 KB = 1,000 bytes).
- **The request a page makes is not always the one to call.** Hacker News search asks Algolia directly with a search key it ships in the page; Hacker News Search publishes its own API (`hn.algolia.com/api/v1/search`), which gave the same first hit with no key. The page-views dashboard's own endpoint answered **401 `auth_required`** when called without the page — it isn't meant for outside use — while Wikimedia's documented REST API gave the same 66,724 views for 16 Nov–15 Dec, from the same counts. Use the tool to learn what data exists and where; then look for the documented endpoint, and don't reuse a key or a token you found in a page.
- **Give the page time.** The search results arrived 9.3–31.1 s into a load whose load event came at 8.8–31.0 s: a tool that stops at the load event sees only a telemetry call. With `wait_for: 4000` every run found the query. The hosted MCP `find_hidden_api` takes `wait_for` since this case (2026-12-16); before, it showed only the telemetry call on this page.
- **A direct call needs a direct client.** No browser and no proxy here: plain HTTPS from one machine, with a `User-Agent` that names the client (Wikimedia asks for one). That suits public APIs meant for it. A site that only serves its data to its own pages, or behind a sign-in, is a page to load in a browser, not an endpoint to call — and its terms decide whether you load it at all.
