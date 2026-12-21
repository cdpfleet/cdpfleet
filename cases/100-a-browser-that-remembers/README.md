# Give an AI agent a browser that remembers

**Medium** · 2026-12-18 · Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/a-browser-that-remembers)

> A private tab handed to an AI agent and taken back: save it, share it as an Agent (CDP) link, let a Playwright script and then browser-use drive it, watch it while it works, turn the link off, and reopen it as the owner — on the agent's page, with the agent's cookie. Then the same tab over MCP with open_private_tab. In Node.js, Python, Java, C# and Go.

## The problem

An agent that starts from a fresh browser every time has to sign in, accept the cookie banner and find its place again on every run — and whatever it did is gone when it ends. A [private tab](https://cdpfleet.com/docs/private-tabs) is a browser of yours with its own [persistent profile](https://cdpfleet.com/docs/profiles): cookies, logins, local storage and the page it was on are kept between sittings, whoever used it last. You can give it to an agent as a link, watch what the agent does, take the link back, and open the tab yourself afterwards — from the dashboard, from code or from your AI assistant. This case does that end to end on public pages, with a cookie only that run knows, so it is plain to see what was kept.

## What we used, and why

| What | Why |
|---|---|
| `POST https://cdpfleet.com/v1/me/private-tabs` `{"name", "url"}` | Saves the tab: a start page, a browser (Chrome unless you pick another) and a profile of its own. Private tabs come with paid plans; the programs use our measuring account's key. |
| `POST /v1/me/private-tabs/{id}/shares` `{"mode": "cdp", "minutes": 10, "expires_in_hours": 1}` | An Agent (CDP) link, `https://cdpfleet.com/tab-cdp/<token>`: whoever holds it can drive the tab with any CDP client, for up to `minutes` of browser time, until `expires_in_hours`. The programs print only its host — the link itself is the key. |
| `chromium.connectOverCDP(<link>)` | The agent's side. Here it is plain Playwright standing in for an agent; browser-use takes the same link as `Browser(cdp_url=…)`, Puppeteer as `connect({browserURL})`. The client's first read of `<link>/json/version` opens the tab. |
| `httpbin.org/cookies/set?case100=<value>` | A public test endpoint that sets a cookie and shows the cookies it got back: a value made fresh for each run, so finding it later proves it was kept, not left over. |
| `POST /v1/me/private-tabs/{id}/watch` | The owner asks for a link to watch whoever is driving, live; the answer says who that is. Anyone with a watch link sees the tab and can't touch it. |
| `DELETE /v1/me/private-tabs/{id}/shares/{share}` | Turns the link off. That also ends the tab's browser, and the tab remembers the page it was on. |
| `POST /v1/me/private-tabs/{id}/launch` → `{url, browser, launch: {profile, proxy}}`, then `POST https://starter.cdpfleet.com/<browser>/session` with `launch` | The owner reopening it from code — what the MCP server's `open_private_tab` does: a session with the tab's profile and exit, then the page it was left on. Right after a link is turned off, its browser can still hold the profile for a moment, so the programs try the launch again while it answers `409 profile_in_use` (up to 30 s). |
| `DELETE /v1/me/private-tabs/{id}` | Deletes the tab and its profile at the end. |
| Once, not per language: `once.mjs` | The same kind of tab over MCP (`save_private_tab`, `open_private_tab`, `navigate`, `snapshot`, `close_private_tab`, `delete_private_tab` against `https://cdpfleet.com/mcp`), and one browser-use run in it: `POST /v1/me/agent-jobs` `{"sdk": "browser-use", "model": "openrouter/anthropic/claude-haiku-5.5", "private_tab_id", "max_usd": 0.1, "max_steps": 8, "output_schema"}` with the account's own OpenRouter key saved in Settings → LLM keys. The answer, steps, tokens and cost come from `GET /v1/jobs/{id}/results`. |

## How it works

1. Save a private tab whose start page shows its cookies, and make a 10-minute Agent (CDP) link for it.
2. As the agent: connect to the link over CDP, set a cookie with a value made for this run, then open a book page.
3. As the owner, while the agent drives: ask for a watch link and read who is driving.
4. The agent disconnects; the owner turns the link off and reads where the tab will reopen.
5. As the owner: get the tab's launch options, start a session with them, open the page it was left on, then read the cookies.
6. Delete the tab. Once, outside the five programs: the same over MCP, and one browser-use run in the tab.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-18):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_DEDICATED_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Who | Step | What came back | At | Measured |
|---|---|---|---|---|
| owner | save the tab | HTTP 201: a chrome tab, start page httpbin.org/cookies | 0.2 s | 2026-12-18T02:14:53.924Z |
| owner | make an agent link | HTTP 201: mode cdp, 10 minutes, a URL on cdpfleet.com (not printed: it is the key to the tab) | 0.3 s | 2026-12-18T02:14:53.924Z |
| agent | agent connects | connectOverCDP on the link: connected in 1.6 s, 1 browser context | 1.9 s | 2026-12-18T02:14:53.924Z |
| agent | agent sets a cookie | httpbin.org/cookies says: case100=node-1797560093924 | 3.9 s | 2026-12-18T02:14:53.924Z |
| owner | owner asks to watch | HTTP 200: a watch link on cdpfleet.com; who is driving: an AI agent via the link "case 100 agent" | 3.9 s | 2026-12-18T02:14:53.924Z |
| agent | agent opens a book page | A Light in the Attic \| Books to Scrape - Sandbox — £51.77 | 7.8 s | 2026-12-18T02:14:53.924Z |
| agent | agent disconnects | browser.close() on the agent's side; still driving: an AI agent via the link "case 100 agent"; saved page: httpbin.org/cookies | 7.8 s | 2026-12-18T02:14:53.924Z |
| owner | owner turns the link off | HTTP 200: driving: nobody; it reopens at books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html; 0 links left | 8 s | 2026-12-18T02:14:53.924Z |
| owner | owner reopens the tab | chrome with the tab's profile (proxy cdpfleet-plan) in 9.4 s after 1 × 409 profile_in_use: books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html — A Light in the Attic \| Books to Scrape - Sandbox | 17.5 s | 2026-12-18T02:14:53.924Z |
| owner | owner reads the cookies | httpbin.org/cookies says: case100=node-1797560093924 | 20.7 s | 2026-12-18T02:14:53.924Z |
| owner | delete the tab | HTTP 200: the tab and its profile are gone | 21 s | 2026-12-18T02:14:53.924Z |
| assistant (MCP) | save_private_tab | save_private_tab httpbin.org/cookies: Saved private tab "case 100 agent" (chrome, start https://httpbin.org/cookies). Open it with open_private_tab. | 0.1 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | open_private_tab | open_private_tab: Opened private tab "case 100 agent" (chrome, session <id>) at its start page https://httpbin.org/cookies — . | 2.8 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | navigate | navigate httpbin.org/cookies/set?case100=mcp-1797595607235: 200 https://httpbin.org/cookies | 3.8 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | snapshot | snapshot: - text: "{ \"cookies\": { \"case100\": \"mcp-1797595607235\" } }" | 0.1 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | navigate | navigate books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html: 200 https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html | 3.7 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | close_private_tab | close_private_tab: Closed private tab "case 100 agent" (session <id>). Its profile and where it was left are saved for next time. | 0.2 s | 2026-12-18T12:06:47.235Z |
| browser-use (agent job) | run in the tab | done: {"first_page_title":"A Light in the Attic \| Books to Scrape - Sandbox","case100":"mcp-1797595607235"} — 3 steps, $0.0013 LLM, 23 billed s | 36 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | open_private_tab | open_private_tab: Opened private tab "case 100 agent" (chrome, session <id>) back where it was left — 1 page(s), in front: https://httpbin.org/cookies — . | 4.3 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | navigate | navigate httpbin.org/cookies: 200 https://httpbin.org/cookies | 2.1 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | snapshot | snapshot: - text: "{ \"cookies\": { \"case100\": \"mcp-1797595607235\" } }" | 0.1 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | close_private_tab | close_private_tab: Closed private tab "case 100 agent" (session <id>). Its profile and where it was left are saved for next time. | 0.2 s | 2026-12-18T12:06:47.235Z |
| assistant (MCP) | delete_private_tab | delete_private_tab: Deleted private tab "case 100 agent" and its profile. | 3.2 s | 2026-12-18T12:06:47.235Z |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **The tab came back where the agent left it, with the agent's cookie.** In every run the owner's session — started from the tab's launch options, with nothing carried over by the program — opened on the book page the agent had left, and `httpbin.org/cookies` still showed the cookie the agent had set, with that run's own value.
- **An agent link is just a CDP endpoint.** `connectOverCDP` on `https://cdpfleet.com/tab-cdp/<token>` gave Playwright the tab in 1.6–2.0 s in all five languages. No API key goes to the agent: the link is all it has, it is limited to one tab and its minutes, and the owner can turn it off at any time.
- **The owner can watch while the agent works.** Asked while the agent was driving, `/watch` answered with a link to watch the tab live and said who was driving: *an AI agent via the link "case 100 agent"*.
- **Disconnecting isn't ending.** When the agent closed its connection, the tab still counted as driven by the link: the link's browser keeps running on its minutes until they run out or the owner turns the link off. Until then the tab's saved place was an older page (the cookie page, or none yet); turning the link off ended the browser and saved the book page at once.
- **Reopening right after can find the profile busy.** A launch straight after the link was turned off was answered `409 profile_in_use` while the link's browser was still closing; in every run, trying again a second later worked, and the owner's tab was open on its page 6–13 s after the launch call. The programs retry for up to 30 s.
- **The same over MCP.** An assistant connected to `https://cdpfleet.com/mcp` saved a tab, opened it with `open_private_tab`, set a cookie with `navigate`, left it on the book page and closed it; on 2026-12-18 the next `open_private_tab` said *back where it was left* and opened the book page, and `snapshot` of `httpbin.org/cookies` showed the same cookie.
- **browser-use, in the same tab, found what MCP had left.** One agent job with `private_tab_id` (browser-use 1.0.12, Claude Haiku 5.5 through the account's own OpenRouter key, `max_usd: 0.1`) answered `{"first_page_title":"A Light in the Attic | Books to Scrape - Sandbox","case100":"mcp-1797595607235"}` — the book page's title and the cookie MCP had set — in 3 steps and 22 s, for 11,497 input and 374 output tokens: **$0.0013** of LLM cost, metered. The job took 36 s and 23 billed browser seconds.
- **An agent job keeps the tab's cookies and its place.** The job ended on `httpbin.org/cookies`, and that is where the tab reopened next: a job writes to the profile (cookies, storage) and moves the tab to the page it ended on, as a person leaving it would. A job started the moment the tab was closed ran straight away: the service waits for the closing browser to let go of the profile.
