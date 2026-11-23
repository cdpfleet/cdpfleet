# Read a page from an AI assistant in one call: MCP Functions vs driving a browser

**Easy** · 2026-11-23 · Chromium · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/mcp-functions-vs-browser)

> An MCP client reads the same two pages two ways through cdpfleet.com/mcp — one `scrape` call per page, or `launch_browser`, `navigate`, `evaluate`, `snapshot` and `close_browser` — and compares the thread-seconds each was billed, read back from the account's history. Then two agents share one API key, each driving its own browser by `browser_name`. In five languages, four of them on the official MCP SDK.

## The problem

An assistant that only needs to read a page — its text, a price, a date — has two ways to do it on cdpfleet's hosted MCP server. It can call `scrape`, one tool call that loads the page in a real browser and returns Markdown plus the values it asked for. Or it can drive a browser: `launch_browser`, `navigate`, `evaluate` or `snapshot`, and `close_browser`. Both are billed in thread-seconds. Which one costs less depends on how the assistant works, and this case measures it, including the time a model spends thinking between calls. It also checks what happens when two agents share one API key.

## What we used, and why

| What | Why |
|---|---|
| `https://cdpfleet.com/mcp` | The hosted MCP server, over Streamable HTTP. A script sends its API key as `Authorization: Bearer <key>`; assistants sign in with OAuth. |
| `scrape` | One call per page: `formats: ["markdown"]` and `extract` with CSS selectors (title, price and stock on the book page; title and "last edited" line on the article). No browser to launch or close. |
| `launch_browser`, `navigate`, `evaluate`, `snapshot`, `close_browser` | The same two reads with a browser: headless Chromium through your own proxy (`PROXY_URL`, `record: false`), the same selectors run by `evaluate`, and an accessibility snapshot of each page as its text. |
| A 3-second pause between browser calls | A stand-in for the model reading a result and deciding the next call. The browser is billed while it waits; a `scrape` call is billed only while it runs. |
| `browser_name` | Two agents, each with its own MCP session on the same key: one launches `research`, the other `checkout`, at the same time. Every browser tool then takes the name. |
| `account` and `GET /v1/me/sessions` | `account` shows the key's live sessions. The history lists each `scrape` call as a `function:scrape` record and each browser as a `chromium` session; billed thread-seconds = (`ended_at` − `started_at`) × `weight`. |

## How it works

1. Functions: in one MCP session, call `scrape` for the book page and then the Wikipedia article, with Markdown and the picked values.
2. Browser: in a new MCP session, launch headless Chromium, then for each page `navigate`, `evaluate` the same selectors and take a `snapshot`; close the browser. Calls back to back.
3. The same browser run again with 3 s before every call after the launch.
4. Look up the two `function:scrape` records and the two browser sessions in the account's history and add up their billed thread-seconds.
5. Two agents at once on the same key: each launches a browser under its own `browser_name` and opens a different page. Then one of them calls `navigate` without a name, `account` counts the live sessions, and each closes its own browser.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-11-23):

- [Node.js](node.mjs) — npm install @modelcontextprotocol/sdk@1.32.2 && node node.mjs
- [Python](main.py) — pip install mcp==2.3.0 requests && python main.py
- [Java](Main.java) — Maven with io.modelcontextprotocol.sdk:mcp:2.1.0 and com.google.code.gson:gson:2.11.0 (the templates/java pom plus the MCP SDK), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package ModelContextProtocol --version 2.3.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go run . (standard library only: JSON-RPC over HTTP)

Environment: `CDPFLEET_API_KEY`, `PROXY_URL` (see [cases/README.md](../README.md#environment)).

## What we got

| Way | Tool calls | Time | Billed | What came back | Measured |
|---|---|---|---|---|---|
| Functions: scrape per page | 2 calls: scrape 5.7 s, scrape 7.6 s | 13.3 s | 13 thread-s (2 function:scrape records) | the book page: A Light in the Attic £51.77, In stock (22 available), Markdown 2,140 chars; the Wikipedia article: Web scraping, Markdown 24,872 chars | 2026-11-23 |
| Browser, calls back to back | 8 calls: launch_browser 0.6 s, navigate 2.6 s and 0.7 s, evaluate/snapshot/close 22–368 ms | 4.6 s | 4.3 thread-s (chromium, weight 1, launch to close) | the book page: A Light in the Attic £51.77, snapshot 2,615 chars; the Wikipedia article: Web scraping, snapshot 25,056 chars | 2026-11-23 |
| Browser, 3 s between calls | 8 calls: launch_browser 0.6 s, navigate 3.0 s and 1.7 s, evaluate/snapshot/close 22–234 ms | 26.8 s | 26.5 thread-s (chromium, weight 1, launch to close) | the book page: A Light in the Attic £51.77, snapshot 2,615 chars; the Wikipedia article: Web scraping, snapshot 25,056 chars | 2026-11-23 |
| Two agents on one key: browser_name "research" | 6 calls in its own MCP session |  | 4.8 thread-s | A Light in the Attic \| Books to Scrape - Sandbox (closed its own browser) | 2026-11-23 |
| Two agents on one key: browser_name "checkout" | 5 calls in its own MCP session |  | 4.9 thread-s | Web scraping - Wikipedia (closed its own browser) | 2026-11-23 |
| Two agents on one key: a call without browser_name | navigate |  |  | refused: No browser named "default". Open: checkout, research (pass browser_name).; live sessions 2 while both ran, 0 after both closed | 2026-11-23 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **Back to back, the browser was 2–3× cheaper.** On 2026-11-23, across five runs (one per language), the two `scrape` calls were billed 11.6–25.1 thread-seconds. The browser run reading the same two pages with calls back to back was billed 4.3–11.7: 2.1–3.0× less in every run. `launch_browser` took 0.5–0.9 s, `navigate` 0.7–8.7 s, and `evaluate`, `snapshot` and `close_browser` 22–400 ms each. A `scrape` call took 4.4–7.1 s for the book page and 6.9–20.9 s for the article: each call loads its page from scratch in a pooled browser, through an exit in a random country unless you set `country`.
- **At a model's pace, `scrape` was cheaper in all five runs.** With 3 s before each of the seven calls after the launch, the browser run was billed 26.0–28.7 thread-seconds, against 11.6–25.1 for the two `scrape` calls. A browser is billed from launch to close, including the time a model spends reading a result and choosing the next call. A `scrape` call is billed only while it runs, so the thinking time costs nothing.
- **Billed time is wall time × one thread, both ways.** The two `scrape` calls appeared in the history as two `function:scrape` records, and each browser as one `chromium` session with weight 1. Each was billed 0.1–0.5 s less than the client waited.
- **Same values, similar amounts of text.** `extract` on `scrape` and the same selectors in `evaluate` returned identical title, price (£51.77) and stock ("In stock (22 available)") in every run. The book page came back as 2,140 characters of Markdown against a 2,615-character snapshot. The article came back as 24,834–24,872 characters of Markdown against a 25,056-character snapshot. That text is what the assistant reads, and it costs about the same either way.
- **`browser_name` lets agents share a key.** Two agents, each in its own MCP session on the same API key, launched `research` and `checkout` at the same moment and drove them independently. `account` showed 2 live sessions. A call without a name was refused at once with "No browser named "default"", followed by the names of the open browsers. Each agent closed its own browser, and the live count was 0 within 77–156 ms. A key can hold up to 5 named browsers, and each counts against the plan's threads ([MCP setup](https://cdpfleet.com/docs/mcp/setup)).
- **Which to use.** Use `scrape` when an assistant reads pages between conversation turns, when it needs a page from another country (`country`), or when it should not have to remember to close anything. Use a browser when one script makes calls back to back, when the agent needs several steps on one page, or when it has to log in or click through a site. To run several such agents on one key, give each its own `browser_name`.
