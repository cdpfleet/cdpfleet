# What can be blocked: how much traffic five real pages really need

**Medium** · 2026-12-15 · Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/what-can-be-blocked)

> Images, web fonts, video, trackers and style sheets blocked one at a time on a news front page, MDN, Wikipedia, an IKEA category page and books.toscrape.com: what each weighs, what the page looks like without it, and what it costs per 1,000 page views on a residential proxy. In Node.js, Python, Java, C# and Go.

## The problem

On a residential proxy you pay for every byte, and most of a page's bytes are things a scraper never reads: pictures, web fonts, a video at the top, analytics. Blocking them is one `page.route` call — but block the wrong thing and the page you get is not the page you wanted (a menu that never opens, a layout that collapses, data that loads with a script you blocked). The [What can be blocked](https://cdpfleet.com/tools/compare/block-test) tool answers this for one page in the dashboard. This case does the same test in your own code on five real pages of different kinds, one load at a time, and puts a price on what each category costs.

## What we used, and why

| What | Why |
|---|---|
| `POST https://starter.cdpfleet.com/chrome/session` `{"headless": "new"}` | One headless Chrome for the whole run: every load goes through it in turn, so each site sees one page load at a time. |
| `browser.newContext({viewport: 1366×900})` per load | A fresh context has an empty cache, so every load pays for everything again — like a scraper that doesn't keep state between pages. |
| `context.route('**/*', …)` → `route.abort()` / `route.continue()` | The blocking itself, the same rules the tool copies for your code: by `resourceType()` (`image`, `font`, `media`, `stylesheet`) or, for trackers, by host (Google Analytics, tag managers, ad and session-replay hosts, and their subdomains). Unblocked loads go through the same handler, so the only difference is what's aborted. |
| `request.sizes()` on `requestfinished` | Request and response headers and bodies as sent over the network (compressed), per request — what a proxy carries and bills. |
| `page.screenshot()` and a pixel comparison in the browser | The share of pixels whose colour moved by more than 48 (summed over red, green and blue) between the full load and the blocked one — the tool's own measure. Under 1% is "same", under 5% "small changes", more "changes the page". |
| A second full load of every page | Real pages change by themselves between two loads (rotating stories, ads, A/B tests). The second load shows how big that noise is, so a "saving" smaller than it isn't read as one. |

## How it works

1. Launch one headless Chrome and connect Playwright to it.
2. For each of the five pages: load it with everything (fresh context, DOM ready plus a fixed 5 s), add up the bytes of every request, by category, and take a screenshot of the first screen.
3. Load it again with everything, to see how much the page changes by itself.
4. Load it five more times, each with one category blocked, and compare each screenshot with the first one.
5. Print, per page, the bytes of each category, the totals of every load and the share of pixels that changed.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-15):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Page | Everything · per 1,000 loads (Tier 1 / Tier 4) | Same page, loaded again | Images | Web fonts | Video and audio | Style sheets | Trackers | Measured |
|---|---|---|---|---|---|---|---|---|
| news front page: theguardian.com/international | 1,423 KB, 72 requests · $7.29 / $0.73 | 1,398 KB · 11% of pixels changed | 522 KB (37%) · blocked: 18% of pixels changed, changes the page | 86 KB (6%) · blocked: 12% of pixels changed, changes the page | 388 KB (27%) · blocked: 0% of pixels changed, same | none loaded | none loaded | 2026-12-15 |
| docs page: developer.mozilla.org/en-US/docs/Web/HTML | 420 KB, 57 requests · $2.15 / $0.22 | 529 KB · 0.3% of pixels changed | 9 KB (2%) · blocked: 0.4% of pixels changed, same | 247 KB (59%) · blocked: 11% of pixels changed, changes the page | none loaded | 30 KB (7%) · blocked: 14% of pixels changed, changes the page | none loaded | 2026-12-15 |
| Wikipedia article: en.wikipedia.org/wiki/Web_scraping | 480 KB, 32 requests · $2.46 / $0.25 | 488 KB · 0% of pixels changed | 93 KB (19%) · blocked: 0.3% of pixels changed, same | none loaded | none loaded | 29 KB (6%) · blocked: 11% of pixels changed, changes the page | none loaded | 2026-12-15 |
| shop category page: ikea.com/us/en/cat/chairs-fu002/ | 1,694 KB, 192 requests · $8.67 / $0.87 | 1,907 KB · 0% of pixels changed | 226 KB (13%) · blocked: 66% of pixels changed, changes the page | 24 KB (1%) · blocked: 0.4% of pixels changed, same | none loaded | 249 KB (15%) · blocked: 54% of pixels changed, changes the page | none loaded | 2026-12-15 |
| scraping sandbox: books.toscrape.com/ | 342 KB, 30 requests · $1.75 / $0.17 | 342 KB · 0% of pixels changed | 186 KB (54%) · blocked: 6% of pixels changed, changes the page | 43 KB (13%) · blocked: 0.3% of pixels changed, same | none loaded | 36 KB (11%) · blocked: 33% of pixels changed, changes the page | none loaded | 2026-12-15 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **Read the weight of a category, not the difference between two loads.** The same page loaded twice, seconds apart, differed by up to half its bytes: the Guardian front page came in at 718 KB and 1,473 KB in one run, MDN at 420 KB and 529 KB (an ad slot). A blocked load's total moves just as much, so "blocking X saved Y%" from two totals is often noise — some runs even show blocking "adding" bytes. What a category weighs in one full load is stable across runs, and it's what blocking it saves at least.
- **Images are the big one, and on Wikipedia they can go.** Images were 54% of books.toscrape.com (185 of 341 KB), 443–522 KB of the Guardian front page, and ~20% of the Wikipedia article (93–101 KB) — where blocking them changed under 1% of the first screen in every run: the article's pictures are further down. On the shop page and books.toscrape.com, product photos are the content: blocking them changed 6% (books) to 31–66% (IKEA) of the screen.
- **Web fonts were most of MDN's weight**: 247 KB of ~430, more than everything else on the page together. Blocking them falls back to system fonts — 11–17% of pixels moved, but the text is all there. For text extraction that's over half the traffic, for nothing lost.
- **Style sheets are cheap and load-bearing.** 29–35 KB on Wikipedia and books.toscrape.com, 249 KB on IKEA — and blocking them changed 10–54% of the screen on MDN, Wikipedia, IKEA and books.toscrape.com. The Guardian front page loads at most one small one (under 1 KB): its CSS is in the page itself. Block them only if you read the HTML and never look at the layout.
- **Trackers weighed nothing here.** None of the tool's tracker hosts was requested on any of the five pages, in any run, within 5 s of a first load from a fresh browser that clicked nothing. Many sites hold analytics until a cookie banner is accepted, so this changes once a script clicks "Accept" — see [case 37](https://cdpfleet.com/docs/cases/cookie-consent-by-country) for consent by country and [case 59](https://cdpfleet.com/docs/cases/intercept-and-block-telemetry) for telemetry after it.
- **A video came and went.** The Guardian front page loaded a 387 KB video in two of the five runs and none in the others; the IKEA page a 546 KB one in two of five. One load doesn't tell you what a page weighs: measure a few, and block `media` if you never need it — it's the category with the least to lose.
- **What it costs:** at Tier 1 ($5 per GB) 1,000 loads of the IKEA page cost $7.99–13.14 with everything (across every full load measured), the Guardian front page $3.68–7.92, MDN $2.15–2.71, Wikipedia $2.20–2.52 and books.toscrape.com $1.75. Dropping images and fonts takes books.toscrape.com to $0.58 per 1,000; dropping images on Wikipedia takes about $0.50 off every 1,000, with no visible change. Tier 4 ($0.50 per GB) is a tenth of each figure — the table has both, per page, for the run shown.
