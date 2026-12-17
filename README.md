# cdpfleet — cloud browsers for Playwright: examples, cases and API docs

[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/cdpfleet/cdpfleet)

**Real browsers in the cloud, driven with Playwright.** One HTTPS call launches a remote browser — Chrome, Edge, Brave, Opera, Chromium, Firefox, Camoufox, WebKit, Patchright, Rebrowser and more, headless or headful — and returns a WebSocket URL. Connect with Playwright from **Node.js, Python, Java, C# or Go** and drive it like a local browser: web scraping, end-to-end testing, browser automation, fingerprint and proxy work, at scale and metered per second.

This repository holds runnable examples, real-world cases, starter templates and the API reference. Full documentation: **[cdpfleet.com/docs](https://cdpfleet.com/docs)**.

## Quickstart

```js
// npm install playwright@1.60.0
import { chromium } from 'playwright';

const KEY = process.env.CDPFLEET_API_KEY;

// 1. Launch a browser (no proxy needed: the plan's shared proxy is used; add "proxy" for your own)
const res = await fetch('https://starter.cdpfleet.com/chromium/session', {
  method: 'POST',
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ headless: true }),
});
const { wsUrl } = await res.json();

// 2. Connect and drive it
const browser = await chromium.connect(wsUrl, { headers: { 'x-api-key': KEY } });
const page = await browser.newPage();
await page.goto('https://example.com');
console.log(await page.title());
await browser.close(); // ends the session and stops billing
```

The same in [Python, Java, C# and Go](examples/quickstart). Get an API key in the [dashboard](https://cdpfleet.com/app).

## What's here

| Folder | What |
|---|---|
| [docs/](docs) | Getting started, the launch and account APIs, proxies, sessions and limits, errors, and every browser's launch options |
| [examples/](examples) | Complete programs in five languages: quickstart, one per browser, and common recipes |
| [cases/](cases) | Hard, real problems solved end to end — fingerprints, proxies, files, WebSockets, worker pools — with code in five languages and real output |
| [templates/](templates) | Ready-to-run starter projects for Node.js, Python, Java, C# and Go |

## SDKs and MCP server

Optional client libraries that launch, connect your own Playwright, retry when the fleet is busy and handle keep_alive — Node.js, Python, Java, C# and Go — plus an MCP server that lets Claude, Cursor or Codex drive a real browser: see [sdk/](sdk). The [code builder](https://cdpfleet.com/docs/builder) writes SDK or plain-Playwright code for any browser.

### MCP server: source in [sdk/mcp](sdk/mcp)

The MCP server is implemented in this repository with the official `@modelcontextprotocol/sdk` and published on npm as [`cdpfleet-mcp`](https://www.npmjs.com/package/cdpfleet-mcp). It runs on your computer over stdio:

```json
{ "mcpServers": { "cdpfleet": { "command": "npx", "args": ["-y", "cdpfleet-mcp"], "env": { "CDPFLEET_API_KEY": "your key" } } } }
```

| File | What |
|---|---|
| [sdk/mcp/src/server.js](sdk/mcp/src/server.js) | Entry point: the stdio server behind the `cdpfleet-mcp` command |
| [sdk/mcp/src/tools.js](sdk/mcp/src/tools.js) | The `McpServer` and all its tools |
| [sdk/mcp/src/http.js](sdk/mcp/src/http.js) | The same tools over Streamable HTTP, hosted at `https://cdpfleet.com/mcp` |

The tools launch and drive a remote browser (`launch_browser`, `navigate`, `snapshot`, `click`, `type`, `screenshot`), read pages without one (`scrape`, `screenshot_url`, `pdf_url`, `geo_compare`), and check them for problems (`page_health`). Setup and the full list: [sdk/mcp/README.md](sdk/mcp/README.md).

## Good to know

- **Playwright or CDP.** Use `browserType.connect(wsUrl)` with the Playwright client of the same minor version as the server — **1.60** (1.64 for Rebrowser). Or launch a Chromium-based browser with `"cdp": true` and connect **Puppeteer**, `connectOverCDP()` or any CDP client to the returned `cdpUrl` ([docs/cdp.md](docs/cdp.md)).
- **Start free.** The Community plan gives 2 threads with 60 browser-minutes each per day, sessions up to 15 minutes and proxies included — [sign up free](https://cdpfleet.com/app#sign-up). Paid plans from $7.50/month: [pricing](https://cdpfleet.com/docs/pricing), [Community vs paid](https://cdpfleet.com/upgrade).
- **Proxies.** Pass yours as `proxy`, or use ours: `"proxy": "cdpfleet-resi-country-us"` — residential IPs by country and sticky session, 4 price tiers from $0.50/GB (mix them per host with `proxy_rules`), $5 free credit. Send none and the free, shared Community proxy is used. See [docs/proxies.md](docs/proxies.md).
- **Try it live.** The dashboard's code generator launches any browser on a start page straight into a live view you control — the same settings are one click away as code. Over the API it's `"start_url"` ([docs/live-view.md](docs/live-view.md#launch-interactive)).
- **Billing is per second while a session runs.** `browser.close()` ends it; a session you never connect to ends after 60 seconds. See [docs/sessions-and-limits.md](docs/sessions-and-limits.md).

## Popular cases

- [What your TLS and HTTP/2 fingerprint looks like in each browser](cases/01-tls-fingerprints) (JA3/JA4, tls.peet.ws)
- [Mobile emulation: iPhone and Android on remote browsers](cases/02-mobile-emulation)
- [Swap a running browser's proxy without restarting it](cases/06-live-proxy-swap)
- [Route specific hosts through different proxies](cases/07-per-host-proxy-rules)
- [A worker pool with retries and backoff](cases/10-worker-pool)
- [Stay logged in across sessions with storageState](cases/11-persist-login)
- [Three countries, one script: Camoufox geo personas](cases/15-three-countries)
- [What headless gives away, what headful fixes, and what neither does](cases/16-headless-tells)
- [Session replay without a vendor: Playwright tracing and video](cases/18-trace-and-video)
- [Four ways to make a request, four different visitors: goto, in-page fetch, page.request](cases/21-proxy-paths)

- [Watch it live: streaming a remote browser to your code](cases/27-live-view)

All 27 in [cases/](cases).

## Support

Questions, bugs in the examples or ideas for a case: open an issue, or write to the address on [cdpfleet.com](https://cdpfleet.com).
