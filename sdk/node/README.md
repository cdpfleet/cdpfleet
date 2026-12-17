# cdpfleet — Node.js SDK

Launch real remote browsers on [cdpfleet](https://cdpfleet.com) and drive them with your own Playwright.

```bash
npm install cdpfleet playwright
```

Any Playwright from 1.56 to 1.66 works (Camoufox up to 1.64, Rebrowser 1.64).

`launch()` asks the fleet for a server of the Playwright version you have installed (`playwrightClient`, sent as
`playwright_client`), so `connect()` matches it; `session.playwrightVersion` says what was started. If a browser
can't serve your version, `launch()` throws `unsupported_playwright_version` with the supported ones; a mismatch at
connect throws `CdpfleetError` `playwright_version_mismatch` naming the version to install.
`connectOverCDP()` works with any version.

```js
import { chromium } from 'playwright';
import { Cdpfleet } from 'cdpfleet';

const fleet = new Cdpfleet(); // reads CDPFLEET_API_KEY
const session = await fleet.launch('chrome', { proxy: 'http://user:pass@proxy.example.com:8080', headless: false });
const browser = await session.connect(chromium);
const page = await browser.newPage();
await page.goto('https://example.com');
console.log(await page.title());
await session.close(); // ends the session and stops billing
```

- `launch` retries 503 (fleet busy) and 429 (rate/thread limits) as the API asks, honouring `Retry-After`.
- `session.connectOverCDP(chromium)` for sessions launched with `cdp: true`.
- **keep_alive** (dedicated threads): call `session.connect()` again after a disconnect to re-attach; `session.close()` ends the session.
- `session.liveLink('control')`, `session.swapProxy(proxy, rules)`, and the account API: `fleet.usage()`, `threads()`, `sessions()`, `recordings()`, `recordingUrl(id)`, `proxyBalance()`.
- **One-step connect URL:** `fleet.connectUrl('chrome', { headless: 'new' })` → `chromium.connect(url, { headers: fleet.headers() })` launches and connects at once (`cdp: true` → a `/cdp` URL for `connectOverCDP`/Puppeteer). Handy for Playwright Test's `wsEndpoint` ([docs](https://cdpfleet.com/docs/connect)).
- Playwright is a peer dependency: you choose the client (1.60; 1.64 for Rebrowser).

Docs: https://cdpfleet.com/docs/sdk · Spec: [../SPEC.md](../SPEC.md)
