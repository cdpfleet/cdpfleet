# Same product, several countries: what Price check and Access check see

**Easy** · 2026-12-17 · Camoufox · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/same-product-several-countries)

> Price check on a subscription plans page, a game store product page and a software pricing page, and Access check on a streaming service's plans page, from Germany, Japan, Brazil, India and Türkiye: the price and currency each country got, every redirect, what was blocked — then one country's price again in a live tab and from code. In Node.js, Python, Java, C# and Go.

## The problem

The same address can show a different price, a different currency or a different site depending on where the visitor is. Checking that by hand means a proxy per country and a lot of screenshots. [Price check](https://cdpfleet.com/tools/checks/price-check) and [Access check](https://cdpfleet.com/tools/checks/access-check) load one page from many countries in a real browser and say, country by country, what it showed: the price and its currency, or whether the page opened normally, redirected, or answered with a block, a challenge or a geo-block. This case runs them on four public pages from five countries on one night and records what came back — prices as shown, without converting them or saying why they differ — then reproduces one country's result in a live tab you can look at yourself.

## What we used, and why

| What | Why |
|---|---|
| `POST https://cdpfleet.com/v1/tools/price-check` `{"url", "countries", "selector", "max_wait": 60, "wait": 50}` | The tool as the dashboard runs it: each country is one page load in our shared browser through an exit in that country, read for a price — the CSS `selector` first, else schema.org `Product`/`Offer` JSON-LD, `product:price` meta tags, then `itemprop="price"`. `wait: 50` answers with the finished check when it takes under 50 s; otherwise `GET /v1/tools/checks/{id}?wait=50` until `status` is `done`. |
| `POST https://cdpfleet.com/v1/tools/access-check` | The same, without a price: a verdict per country (`ok`, `geo_blocked`, `challenge`, `blocked`, …) and what was seen, including `redirected to <host>` when the page ended on another site. |
| One country per call, one call at a time | So no site ever has more than one of our browsers on it. Put all the countries in one call and the check runs as many at once as your threads allow (up to 8): the same rows, sooner. |
| A pause and a retry | A country whose exit is down for a moment answers `country_unavailable` at once; the programs wait 30 s and try again (twice at most). A page that timed out is tried again at once. (The United States and the United Kingdom were unavailable on the Community proxy all night, so they aren't in this run.) |
| `results.<cc>`: `http_status`, `final_url`, `redirects`, `title`, `price` / `verdict`, `duration_ms` | What each country got. The programs drop `screenshot_url` (a link that needs no key) and `call_id` before printing. |
| The row's **Live tab** button = `POST https://cdpfleet.com/v1/functions/livetab` `{"url": <the row's final_url>, "country": "jp"}` | A real tab on that page, in that country, that you open at `live_url` and use with your own mouse and keyboard. `GET /v1/functions/livetab/{id}` says where the tab is and its title; `DELETE` closes it. The programs print only the link's host: anyone with the link controls the tab. |
| The row's **Code** button = `POST https://cdpfleet.com/v1/functions/scrape` `{"url", "country": "jp", "formats": ["screenshot"], "extract": {"title": "title", "price": <selector>}}` + `"max_wait": 60` | The same country's price from your own code, in one call. The button's call leaves `max_wait` at the default 20 s; this page took 16–55 s to load from Japan, and in four of five earlier runs the call without it timed out (`408`), so the programs give it 60. |

## How it works

1. For each page, for each country in turn: run Price check (or Access check) for that one country and keep its result row.
2. Print, per page and country, the HTTP status, where the page ended, the title and the price or verdict.
3. Take one row — the software pricing page in Japan — and open its final URL in a live tab in Japan, as the row's Live tab button does; read where the tab is and its title, then close it.
4. Run the row's Code call (one scrape in Japan with the same selector) and read the price again.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-17):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Page | Country | What the check saw | Where it ended | Title | Load | Measured |
|---|---|---|---|---|---|---|
| Price check · subscription plans: help.netflix.com/en/node/24926 · selector `h3 + ul > li` | Germany (de) | **6.99 EUR** — read "Standard with ads: 6.99€  / month" (your selector) | the same URL, no redirect | Plans and Pricing \| Netflix Help Center | 11.2 s | 2026-12-17 |
| Price check · subscription plans: help.netflix.com/en/node/24926 · selector `h3 + ul > li` | Japan (jp) | **990 JPY** — read "Standard with ads*: 990 JPY/month" (your selector) | the same URL, no redirect | Plans and Pricing \| Netflix Help Center | 21.3 s | 2026-12-17 |
| Price check · subscription plans: help.netflix.com/en/node/24926 · selector `h3 + ul > li` | Brazil (br) | **25.9 BRL** — read "Standard with ads: R$25,90 / month" (your selector) | the same URL, no redirect | Plans and Pricing \| Netflix Help Center | 19.3 s | 2026-12-17 |
| Price check · subscription plans: help.netflix.com/en/node/24926 · selector `h3 + ul > li` | India (in) | **149 INR** — read "Mobile: ₹149 INR/month" (your selector) | the same URL, no redirect | Plans and Pricing \| Netflix Help Center | 18.6 s | 2026-12-17 |
| Price check · subscription plans: help.netflix.com/en/node/24926 · selector `h3 + ul > li` | Türkiye (tr) | **259.99 TRY** — read "Basic: 259.99 TRY/month" (your selector) | the same URL, no redirect | Plans and Pricing \| Netflix Help Center | 17.7 s | 2026-12-17 |
| Price check · international retailer: www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition | Germany (de) | **19.99 EUR** (schema.org Product) | the same URL, no redirect | The Witcher 3: Wild Hunt — Remastered 60% off \| GOG.COM | 23.9 s | 2026-12-17 |
| Price check · international retailer: www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition | Japan (jp) | **2,640 JPY** (schema.org Product) | the same URL, no redirect | The Witcher 3: Wild Hunt — Remastered 60% off \| GOG.COM | 61.0 s | 2026-12-17 |
| Price check · international retailer: www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition | Brazil (br) | **63.99 BRL** (schema.org Product) | the same URL, no redirect | The Witcher 3: Wild Hunt — Remastered 60% off \| GOG.COM | 34.5 s | 2026-12-17 |
| Price check · international retailer: www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition | India (in) | **19.99 USD** (schema.org Product) | the same URL, no redirect | The Witcher 3: Wild Hunt — Remastered 60% off \| GOG.COM | 42.4 s | 2026-12-17 |
| Price check · international retailer: www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition | Türkiye (tr) | **642.85 TRY** (schema.org Product) | the same URL, no redirect | The Witcher 3: Wild Hunt — Remastered 60% off \| GOG.COM | 30.1 s | 2026-12-17 |
| Price check · software pricing: www.jetbrains.com/idea/buy/ · selector `[data-test="product-price"]` | Germany (de) | **719 EUR** — read "€719.00" (your selector) | the page changed its own address to /idea/buy/?section=commercial&billing=yearly&special-offers=discounts | Buy IntelliJ IDEA | 60.7 s | 2026-12-17 |
| Price check · software pricing: www.jetbrains.com/idea/buy/ · selector `[data-test="product-price"]` | Japan (jp) | **100,660 JPY** — read "100,660 JPY" (your selector) | the page changed its own address to /idea/buy/?section=commercial&billing=yearly&special-offers=discounts | Buy IntelliJ IDEA | 55.0 s | 2026-12-17 |
| Price check · software pricing: www.jetbrains.com/idea/buy/ · selector `[data-test="product-price"]` | Brazil (br) | **719 USD** — read "US $719.00" (your selector) | the page changed its own address to /idea/buy/?section=commercial&billing=yearly&special-offers=discounts | Buy IntelliJ IDEA | 19.5 s | 2026-12-17 |
| Price check · software pricing: www.jetbrains.com/idea/buy/ · selector `[data-test="product-price"]` | India (in) | **719 USD** — read "US $719.00" (your selector) | the page changed its own address to /idea/buy/?section=commercial&billing=yearly&special-offers=discounts | Buy IntelliJ IDEA | 15.0 s | 2026-12-17 |
| Price check · software pricing: www.jetbrains.com/idea/buy/ · selector `[data-test="product-price"]` | Türkiye (tr) | **719 USD** — read "US $719.00" (your selector) | the page changed its own address to /idea/buy/?section=commercial&billing=yearly&special-offers=discounts | Buy IntelliJ IDEA | 15.4 s | 2026-12-17 |
| Access check · streaming plans (one country): www.hulu.com/welcome | Germany (de) | **ok** — redirected to www.disneyplus.com | HTTP 302 to www.disneyplus.com/de-de | Sieh dir neue Originals, Blockbuster und Serien an – Disney+ Deutschland | 15.3 s | 2026-12-17 |
| Access check · streaming plans (one country): www.hulu.com/welcome | Japan (jp) | **ok** | the same URL, no redirect | Stream TV and Movies Live and Online \| Hulu | 26.3 s | 2026-12-17 |
| Access check · streaming plans (one country): www.hulu.com/welcome | Brazil (br) | **ok** — redirected to www.disneyplus.com | HTTP 302 to www.disneyplus.com/pt-br | Disney+ Brasil \| Filmes, séries e esportes ilimitados | 18.3 s | 2026-12-17 |
| Access check · streaming plans (one country): www.hulu.com/welcome | India (in) | **ok** — redirected to www.hotstar.com | HTTP 302 → 302 to www.hotstar.com/in/home | JioHotstar - Watch TV Shows, Movies, Specials, Live Cricket & Football | 34.6 s | 2026-12-17 |
| Access check · streaming plans (one country): www.hulu.com/welcome | Türkiye (tr) | **ok** — redirected to www.disneyplus.com | HTTP 302 to www.disneyplus.com/tr-tr | Yeni orijinal içerikleri, gişe rekortmeni filmleri ve sevilen dizileri izle - Disney+ Türkiye | 16.4 s | 2026-12-17 |
| Live tab from the result row · software pricing | Japan (jp) | row: **100,660 JPY** · live tab: HTTP 200, a link on cdpfleet.com, tab open · closed: HTTP 200 · Code call: "100,660 JPY" | the row's final URL | Buy IntelliJ IDEA | — | 2026-12-17 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **One address, five currencies.** Netflix's plans and pricing article stays on the same URL in every country, with no redirect, and lists that country's prices: **6.99 EUR** in Germany, **990 JPY** in Japan, **25.90 BRL** in Brazil, **149 INR** in India and **259.99 TRY** in Türkiye — the same in every run, in all five languages.
- **The same selector can read a different plan.** `h3 + ul > li` is the first line of that article's price list. In Germany, Japan and Brazil that line is *Standard with ads*; in India it is *Mobile* and in Türkiye *Basic*, because the plans on offer differ by country. The check returns the text it read (`price.text`) next to the number: read it before comparing two countries.
- **No selector needed where the page says its price.** GOG's product page carries a schema.org `Product` offer, and Price check read it in every country without a selector: **19.99 EUR**, **2,640 JPY**, **63.99 BRL**, **642.85 TRY** — and **19.99 USD** in India, the one country of the five not priced in its own currency. The title said "60% off" all night: these are the sale prices on 17 December.
- **Same number, different currency.** JetBrains' IntelliJ IDEA page showed its first price as **€719.00** in Germany, **100,660 JPY** in Japan and **US $719.00** in Brazil, India and Türkiye. Its address also changed — a query string (`?section=commercial&billing=yearly…`) was added by the page itself, with no HTTP redirect, so `final_url` differs while `redirects` is empty.
- **"Accessible" isn't "the same page".** Access check found no block, challenge, CAPTCHA or geo-block on Hulu's plans page anywhere. But only Japan stayed on `hulu.com/welcome`: Germany, Brazil and Türkiye got a `302` to that country's Disney+ site, and India went on from `disneyplus.com` to JioHotstar (`hotstar.com/in/home`). The `redirected to <host>` indicator and `final_url` are where that shows. In two of five earlier runs the service reported no HTTP status and no redirect chain for Türkiye, though the Disney+ page loaded with its title.
- **One country's price again, two ways.** The Japan row of the software page opened in a live tab on the row's final URL in Japan, with the same title, in every run; whoever opens its link sees and uses that page, then the programs closed it. The row's Code call — one scrape in Japan with the same selector — read **100,660 JPY** again once it was given `max_wait: 60`. With the default 20 s it timed out (`408`) in four of five earlier runs: this page took 16–55 s to load from Japan.
- **Plan for slow countries and missing exits.** Each country took 10–61 s; one page in five countries, one at a time, took 1–4 minutes. The United States and the United Kingdom answered `country_unavailable` on the Community proxy all night, and Canada and Türkiye did for a moment during earlier runs — a check says so at once (`unreachable`), so waiting 30 s and trying again is enough.
