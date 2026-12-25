# Cases

Hard, real browser-automation problems solved end to end — what we tried, which options we used and why, the code in Node.js, Python, Java, C# and Go, and the real output. Every case is run on the production fleet in all five languages before it's published. They're also on [cdpfleet.com/docs/cases](https://cdpfleet.com/docs/cases); new ones are added regularly.

| # | Case | Difficulty | Browsers |
|---|---|---|---|
| #104 | [Use your own Playwright version](104-use-your-own-playwright-version) | Easy | Firefox, Rebrowser, Camoufox, Google Chrome |
| #103 | [Turn clicks into a how-to guide](103-turn-clicks-into-a-how-to-guide) | Easy | Google Chrome |
| #102 | [Monitor a page that turns bots away](102-monitor-a-page-that-turns-bots-away) | Easy | Camoufox, Google Chrome |
| #101 | [Reach a protected page, attempt by attempt](101-reach-a-protected-page) | Medium | Camoufox, Google Chrome, Patchright |
| #100 | [Give an AI agent a browser that remembers](100-a-browser-that-remembers) | Medium | Google Chrome |
| #99 | [Same product, several countries: what Price check and Access check see](99-same-product-several-countries) | Easy | Camoufox |
| #98 | [Find the hidden API behind a page, then skip the page](98-find-the-hidden-api) | Easy | Google Chrome |
| #97 | [What can be blocked: how much traffic five real pages really need](97-what-can-be-blocked) | Medium | Google Chrome |
| #96 | [Your first hour with cdpfleet: the published snippets, copied as they are and timed](96-your-first-hour) | Easy | Chromium |
| #95 | [A week of hourly checks: what four monitors actually caught, what they missed, and what it cost](95-a-week-of-monitor-checks) | Easy | Camoufox |
| #94 | [What happens to your profile when a session ends badly: timeouts, kills and browser crashes](94-profile-after-a-bad-end) | Easy | Google Chrome |
| #93 | [Retrying a browser API the right way: 429 vs 503 and Retry-After](93-retry-429-vs-503) | Easy | Chromium |
| #92 | [When the fleet is full: 503 capacity_full and Retry-After, vs your own 429 thread cap](92-shared-capacity-full) | Easy | Chromium |
| #91 | [Read a page from an AI assistant in one call: MCP Functions vs driving a browser](91-mcp-functions-vs-browser) | Easy | Chromium |
| #90 | [What a warmup job leaves behind: the cookies, storage and visit history in the profile it warmed](90-what-a-warmup-leaves-behind) | Medium | Camoufox |
| #89 | [Watch a page live: its XHR calls, DOM changes and WebSocket messages over SSE and a signed webhook](89-watch-a-page-live) | Medium | Google Chrome |
| #88 | [A monitor end to end: create it, trigger a change, verify the signed webhook, read the diff and history](88-monitor-end-to-end) | Medium | Camoufox |
| #87 | [Geo compare: the same pages from five countries in one call, and reading the diff](87-geo-compare) | Easy | Camoufox |
| #86 | [Crawl a whole site as a job: map, crawl, stop, resume, results, zip and a signed webhook](86-crawl-a-site-as-a-job) | Medium | Camoufox |
| #85 | [A Function or your own browser? Screenshot, PDF and Markdown of the same pages, timed and billed](85-function-vs-your-own-browser) | Easy | Chromium, Camoufox |
| #84 | [Does the TLS fingerprint (JA4) explain which browsers got in? Twelve browsers against six vendors](84-ja4-vs-vendor-verdicts) | Medium | Google Chrome, Microsoft Edge, Brave, Opera, Yandex Browser, Naver Whale, Chromium, Patchright, Firefox, WebKit, Camoufox |
| #83 | [Brave's fingerprint randomisation per site, per context and per launch, and what public fingerprint pages make of it](83-brave-farbling) | Medium | Brave, Google Chrome |
| #82 | [Kept downloads in practice: a person in Launch interactive and an AI agent over MCP](82-downloads-in-practice) | Easy | Chromium |
| #81 | [Behaviour scoring: Camoufox humanize on and off vs plain Chrome clicks on a public bot-test form](81-behaviour-scoring-humanize) | Medium | Camoufox, Google Chrome |
| #80 | [How many tabs fit in one session, by plan, browser and "memory"](80-tabs-and-memory-by-plan) | Easy | Chromium, Firefox, WebKit |
| #79 | [MCP in action: an MCP client drives a cloud browser through cdpfleet.com/mcp](79-mcp-in-action) | Easy | Chromium |
| #78 | [keep_alive: an agent run that survives its client going away](78-keep-alive-reconnect) | Medium | Chromium |
| #77 | [Kasada and AWS WAF on real sites: twelve browsers, four sites, one exit each](77-kasada-and-aws-waf-by-browser) | Medium | Google Chrome, Microsoft Edge, Brave, Opera, Yandex Browser, Naver Whale, Chromium, Patchright, Firefox, WebKit, Camoufox |
| #76 | [The SDK vs plain Playwright: the same scrape, and what happens at the thread cap](76-sdk-vs-plain-playwright) | Easy | Chromium |
| #75 | [HUMAN on real sites: twelve browsers, three sites, one exit each](75-human-real-sites-by-browser) | Medium | Google Chrome, Microsoft Edge, Brave, Opera, Yandex Browser, Naver Whale, Chromium, Patchright, Firefox, WebKit, Camoufox |
| #74 | [Does the browser agree with its IP? Timezone, language and WebRTC through exits in three countries](74-timezone-locale-ip-consistency) | Medium | Camoufox, Google Chrome |
| #73 | [Akamai on real sites: twelve browsers, three sites, one exit each](73-akamai-real-sites-by-browser) | Medium | Google Chrome, Microsoft Edge, Brave, Opera, Yandex Browser, Naver Whale, Chromium, Patchright, Firefox, WebKit, Camoufox |
| #72 | [Stay under the tab and memory caps: reuse a few pages, close what you're done with](72-stay-under-the-caps) | Easy | Chromium |
| #71 | [DataDome on real sites: twelve browsers, three sites, one exit each](71-datadome-real-sites-by-browser) | Medium | Google Chrome, Microsoft Edge, Brave, Opera, Yandex Browser, Naver Whale, Chromium, Patchright, Firefox, WebKit, Camoufox |
| #70 | [Cloudflare on real sites: twelve browsers, three sites, one exit each](70-cloudflare-real-sites-by-browser) | Medium | Google Chrome, Microsoft Edge, Brave, Opera, Yandex Browser, Naver Whale, Chromium, Patchright, Firefox, WebKit, Camoufox |
| #69 | [VPN Tunnel vs a plain residential proxy: WebRTC, HTTP/3 and two bot-protection pages](69-vpn-tunnel-vs-proxy) | Medium | Google Chrome, Camoufox |
| #68 | [CAPTCHA demo pages: what reCAPTCHA v3 scores and hCaptcha show seven browsers, and why a demo can't rank them](68-captcha-scores-by-browser) | Easy | Chromium, Google Chrome, Microsoft Edge, Brave, Camoufox, Firefox, WebKit |
| #67 | [Akamai and HUMAN: what gets through? Four browsers, three networks, the vendors' own sites](67-akamai-and-human-what-gets-through) | Medium | Chromium, Google Chrome, Microsoft Edge, Camoufox |
| #66 | [Which fingerprints stay the same across launches: canvas, WebGL, audio and fonts on seven browsers](66-fingerprint-stability-across-launches) | Medium | Google Chrome, Microsoft Edge, Chromium, Brave, Camoufox, Firefox, WebKit |
| #65 | [DataDome: what gets through? Four browsers, three networks, DataDome's own site](65-datadome-what-gets-through) | Medium | Chromium, Google Chrome, Microsoft Edge, Camoufox |
| #64 | [Cloudflare: what gets through? Four browsers, three networks, four public test pages](64-cloudflare-what-gets-through) | Medium | Chromium, Google Chrome, Microsoft Edge, Camoufox |
| #63 | [What four public bot-test pages say about five fleet browsers](63-what-fingerprint-test-pages-see) | Easy | Chromium, Google Chrome, Patchright, Camoufox, WebKit |
| #62 | [Which bot protection is this? Detect the vendor from cookies, headers and requests](62-which-bot-protection-is-this) | Easy | Chromium |
| #61 | [Borrow the page's token and read its paginated API directly](61-scrape-a-paginated-json-api-with-a-token) | Medium | Chromium |
| #60 | [A multi-step checkout end to end: wait for each step, and check what you typed](60-fill-a-multi-step-form) | Easy | Chromium |
| #59 | [Block analytics and beacons, keep the page: what telemetry a scraper sends without knowing](59-intercept-and-block-telemetry) | Easy | Chromium |
| #58 | [Do it by hand in live view, then let your code finish in the same browser](58-launch-interactive-to-code) | Medium | Chromium |
| #57 | [Inspect and edit the cookie jar of a remote browser — and why WebKit refuses cookies on httpbin.org](57-inspect-and-edit-the-cookie-jar) | Easy | Chromium, Firefox, WebKit |
| #56 | [A slow phone on a fast server: CPU throttling over a CDP session](56-cpu-throttling-via-cdp) | Easy | Chromium |
| #55 | [Core Web Vitals from a remote browser: LCP, CLS and TTFB in lab runs](55-core-web-vitals-via-cdp) | Easy | Chromium |
| #54 | [The WebRTC IP leak test behind a proxy: what Chromium, Chrome, Firefox and Camoufox reveal](54-webrtc-ip-leak) | Medium | Chromium, Google Chrome, Firefox, Camoufox |
| #53 | [Surviving a soft block: honour Retry-After, then move to another exit without losing the login](53-soft-block-backoff) | Medium | Chromium |
| #52 | [Installed fonts as a fingerprint: what a width probe sees on each Camoufox persona](52-fonts-fingerprint) | Medium | Camoufox |
| #51 | [Cut residential spend: the page on Tier 1, the images on Tier 4, in one session](51-resi-tiers-mix) | Medium | Chromium |
| #50 | [A price watcher in one program: two snapshots minutes apart, diffed, billed only while reading](50-price-watch) | Easy | Chromium |
| #49 | [The same Camoufox device across relaunches: what a persistent profile keeps, and what it doesn't](49-camoufox-same-device) | Medium | Camoufox |
| #48 | [Mock, patch and fail API responses with route.fulfill on remote browsers](48-mock-api-responses) | Medium | Chromium, Firefox, WebKit |
| #47 | [A first free scrape on the Community plan: no proxy to bring, country and sticky exits included](47-community-first-scrape) | Easy | Chromium |
| #46 | [Browser extensions aren't supported — what to use instead](46-no-extensions) | Easy | Google Chrome, Firefox |
| #45 | [Clipboard and file permissions on remote browsers: what's blocked and what works](45-clipboard-and-files) | Medium | Chromium, Google Chrome, Firefox, WebKit |
| #44 | [Print to PDF across browsers: which engines can, and the fallback for the rest](44-print-to-pdf) | Easy | Chromium, Google Chrome, Microsoft Edge, Firefox, Camoufox, WebKit |
| #43 | [Can a page tell your automation client is listening? CDP and the console](43-cdp-detectability) | Medium | Chromium, Patchright, Google Chrome, Camoufox |
| #42 | [Puppeteer on real Google Chrome: cdpUrl, raw CDP and request interception](42-puppeteer-on-real-chrome) | Easy | Google Chrome |
| #41 | [A scrape broke: find out why from its session recording](41-replay-a-failed-run) | Easy | Chromium |
| #40 | [Persistent profiles: what a saved browser profile keeps, and what it doesn't](40-persistent-profiles) | Easy | Chromium |
| #39 | [Saved the login, still logged out: storageState and IndexedDB](39-indexeddb-login-state) | Medium | Chromium |
| #38 | [Logging in through a TOTP two-factor prompt from a remote browser](38-totp-login) | Medium | Chromium |
| #37 | [Cookie banners by country: the same five sites from Germany and from the US](37-cookie-consent-by-country) | Medium | Chromium |
| #36 | [Slow 3G on a remote browser: network throttling over a CDP session](36-slow-network) | Easy | Chromium |
| #35 | [A German IP with a UTC clock: making location, timezone and permissions agree](35-geolocation-and-permissions) | Easy | Chromium |
| #34 | [Record a page once, replay it offline: HAR files with a remote browser](34-har-record-and-replay) | Medium | Chromium |
| #33 | [When is a page ready? commit, domcontentloaded, load, networkidle or a selector](33-wait-strategies) | Easy | Chromium |
| #32 | [A page for an LLM: HTML, innerText or the accessibility snapshot?](32-page-to-text-for-llms) | Easy | Chromium |
| #31 | [Content you can't querySelector: iframes and shadow DOM](31-iframes-and-shadow-dom) | Medium | Chromium |
| #30 | [Five pages at once: parallel tabs in one browser session](30-parallel-pages) | Easy | Chromium |
| #29 | [Visual capture: full-page screenshot, element crop and PDF in one session](29-screenshot-and-pdf) | Easy | Chromium |
| #28 | [Scrape a catalogue page by page: structured data from rendered HTML](28-structured-extraction) | Easy | Chromium |
| #27 | [Watch it live: streaming a remote browser to your code, frame by frame](27-live-view) | Easy | Chromium, Firefox |
| #26 | [Same Chrome, two doors: Playwright's protocol (wsUrl) or CDP (cdpUrl)](26-playwright-vs-cdp) | Medium | Google Chrome |
| #25 | [No proxy of your own: rotating, country and sticky residential IPs with one token](25-residential-without-a-proxy) | Easy | Chromium |
| #24 | [New tabs, window.open and the three blocking dialogs: everything that interrupts a script](24-popups-and-dialogs) | Easy | Chromium |
| #23 | [Download every image on a page without downloading it twice](23-image-download) | Easy | Chromium |
| #22 | [Check every link on a page: 73 links in seconds, from inside the browser](22-link-checker) | Easy | Chromium |
| #21 | [Four ways to make a request, four different visitors: goto, in-page fetch, page.request and your own client](21-proxy-paths) | Medium | Chromium |
| #20 | [Three visitors, one thread: browser contexts instead of sessions](20-contexts-not-sessions) | Easy | Chromium |
| #19 | [Fetch first, browser second: paying for JavaScript only when the page needs it](19-fetch-first) | Easy | Chromium |
| #18 | [Session replay without a vendor: Playwright tracing and video on a remote browser](18-trace-and-video) | Easy | Chromium |
| #17 | [Infinite scroll, two ways: scroll like a user, or call the JSON the page calls](17-infinite-scroll) | Easy | Chromium |
| #16 | [What headless gives away, what headful fixes, and what neither does](16-headless-tells) | Medium | Chromium, Patchright, Camoufox |
| #15 | [Three countries, one script — and reading values the way the site does](15-three-countries) | Hard | Camoufox |
| #14 | [What your proxy costs you in page speed](14-proxy-speed) | Medium | Chromium |
| #13 | [Real-time sites through a proxy: WebSocket latency by proxy](13-websockets-through-proxies) | Medium | Chromium |
| #12 | [Files across the wire: uploading to and downloading from a remote browser](12-files-up-and-down) | Medium | Chromium |
| #11 | [Log in once, stay logged in: carrying a session between browsers](11-persist-login) | Easy | Chromium, Firefox |
| #10 | [A thread-aware worker pool: one session per page vs. reusing sessions](10-worker-pool) | Hard | Chromium |
| #9 | [Setting a header the wrong way: header order as a fingerprint](09-headers-and-h2) | Hard | Google Chrome |
| #8 | [A bandwidth diet for residential proxies: what blocking really saves](08-bandwidth-diet) | Medium | Chromium |
| #7 | [Different sites, different proxies, one browser: proxy_rules](07-per-host-proxy-rules) | Medium | Chromium |
| #6 | [Swap a proxy mid-session without losing the login — and the keep-alive trap](06-live-proxy-swap) | Hard | Chromium |
| #5 | [Three Chromium builds against common bot checks, headless and headful](05-stealth-builds) | Hard | Chromium, Google Chrome, Patchright |
| #4 | [A German Windows persona with Camoufox — and the one setting that broke it](04-camoufox-persona) | Hard | Camoufox |
| #3 | [Stable, beta, dev and an older major: four Chromes side by side](03-chrome-versions) | Easy | Google Chrome |
| #2 | [Emulating an iPhone on real Chrome: what changes, and what gives you away](02-mobile-emulation) | Medium | Google Chrome |
| #1 | [What your browser says before it says anything: TLS and HTTP/2 fingerprints](01-tls-fingerprints) | Medium | Google Chrome, Microsoft Edge, Firefox, Camoufox, WebKit |

## Environment

The programs read their configuration from environment variables:

| Variable | What |
|---|---|
| `CDPFLEET_API_KEY` | your API key (dashboard → API keys) |
| `COMMUNITY_API_KEY` | an API key of an account on the free Community plan (cases about that plan) |
| `CDPFLEET_DEDICATED_API_KEY` | an API key of an account on a dedicated plan (optional; cases that compare plans) |
| `PROXY_URL` | your proxy, e.g. `http://user:pass@proxy.example.com:8000` |
| `PROXY_URL_DE`, `PROXY_URL_US`, `PROXY_URL_JP` | proxy exits in Germany, the US, Japan (cases that compare countries) |
| `SOCKS_PROXIES` | comma-separated `socks5://user:pass@host:port` proxies (cases that use several proxies) |

Each case's README lists the ones it needs and how to install and run it in each language.
