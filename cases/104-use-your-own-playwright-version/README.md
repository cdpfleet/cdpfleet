# Use your own Playwright version

**Easy** · 2026-12-25 · Firefox, Rebrowser, Camoufox, Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/use-your-own-playwright-version)

> Playwright's `connect()` needs the client and the server on the same version, so the fleet starts the server of yours: which versions each of the 12 browsers serves, what the launch reply's `playwright_version` says, the `428 playwright_version_mismatch` you get when they differ and the one-field fix, and real Playwright 1.52, 1.60 and 1.64 clients on the connect URL. Measured 2026-12-25, in Node.js, Python, Java, C# and Go.

## The problem

Playwright's own protocol (`connect()`, the one Firefox and WebKit need) refuses to work when the client and the server are on different Playwright versions. A test suite pins its Playwright, and different projects pin different ones, so a remote browser that only offers one server version means upgrading or downgrading the whole suite to use it. cdpfleet starts the server of your client's version instead: Playwright 1.56 to 1.66 on most browsers. This case asks every browser which versions it has, shows what happens when the versions don't match, and the fix.

## What we used, and why

| What | Why |
|---|---|
| `POST https://starter.cdpfleet.com/<browser>/session` `{"playwright_client": "1.60"}` | Names your client's version (major.minor; `"1.60.0"` works too). Without it the server is 1.60 (1.64 on Rebrowser). See [playwright_client](https://cdpfleet.com/docs/options/playwright_client). |
| The launch reply's `playwright_version` | The full version of the server that was started, e.g. `1.60.0` or `1.64.1`: compare it with your client's before connecting. |
| `400 unsupported_playwright_version` | A version the browser doesn't have is refused before a browser starts; the reply lists the versions it does have in `supported`. |
| `428 playwright_version_mismatch` | Connecting a client to a server of another version. Playwright prints it as the WebSocket error, with both versions. |
| The connect URL `wss://router01.cdpfleet.com/connect/<browser>` | Launches and connects in one `connect()`, and reads the version from your client's user-agent, so there is nothing to set. See [/docs/connect](https://cdpfleet.com/docs/connect). |
| `cdp: true` and `connectOverCDP` | CDP is not Playwright's own protocol: on the Chromium browsers that offer it, any client version connects. |

## How it works

1. For each of the 12 browsers, launch with `playwright_client: "1.52"`, a version none of them has, and record the refusal's `supported` list.
2. On Firefox: launch without the field, with `"1.64"`, and with the installed client's version (1.60); connect each with the installed client and load example.com, or record the error.
3. On Rebrowser: launch without the field, then with the installed client's version.
4. On Chrome: launch with `cdp: true` and connect over CDP.
5. End every session with `DELETE /v1/me/threads/:id`.
6. Once: real Playwright 1.52 and 1.64 clients (Node) on the connect URL for Firefox, Rebrowser and Camoufox.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-25):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Run | Browser | Launch | What happened | Measured |
|---|---|---|---|---|
| node (client 1.60) | firefox | no playwright_client | server 1.60.0 · connected over Playwright, "Example Domain" | 2026-12-25T02:05:58.291Z |
| node (client 1.60) | firefox | playwright_client 1.64 | server 1.64.1 · connect 428 playwright_version_mismatch | 2026-12-25T02:05:58.291Z |
| node (client 1.60) | firefox | playwright_client 1.60 (the installed client) | server 1.60.0 · connected over Playwright, "Example Domain" | 2026-12-25T02:05:58.291Z |
| node (client 1.60) | rebrowser | no playwright_client | server 1.64.102 · connect 428 playwright_version_mismatch | 2026-12-25T02:05:58.291Z |
| node (client 1.60) | rebrowser | playwright_client 1.60 (the installed client) | launch 400 unsupported_playwright_version (supported: 1.64) | 2026-12-25T02:05:58.291Z |
| node (client 1.60) | chrome | cdp: true, connect over CDP | server 1.60.0 · connected over CDP, "Example Domain" | 2026-12-25T02:05:58.291Z |
| once · Node client 1.52.0 | firefox | connect URL, no field | 400 unsupported_playwright_version | 2026-12-25T02:03:26.431Z |
| once · Node client 1.52.0 | rebrowser | connect URL, no field | 400 unsupported_playwright_version | 2026-12-25T02:03:26.431Z |
| once · Node client 1.52.0 | camoufox | connect URL, no field | 400 unsupported_playwright_version | 2026-12-25T02:03:26.431Z |
| once · Node client 1.64.1 | firefox | connect URL, no field | connected, "Example Domain" (browser 157.0), 3.8 s | 2026-12-25T02:03:26.431Z |
| once · Node client 1.64.1 | rebrowser | connect URL, no field | connected, "Example Domain" (browser 156.0.8078.4), 3.2 s | 2026-12-25T02:03:26.431Z |
| once · Node client 1.64.1 | camoufox | connect URL, no field | connected, "Example Domain" (browser 156.0.1-beta.34), 6.1 s | 2026-12-25T02:03:26.431Z |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **Which versions each browser serves.** Asked for 1.52, every browser refused before starting one, with its list: 1.56–1.66 on chrome, edge, brave, opera, whale, yandex, chromium, patchright, firefox, webkit; 1.64 on rebrowser; 1.56–1.64 on camoufox. The same lists in all 5 runs. No browser was started, so asking costs nothing.
- **The reply says which server you got.** Without the field Firefox started 1.60.0, and the installed 1.60 client connected. With `"playwright_client": "1.64"` it started 1.64.1, and the same client was refused at connect: "428 playwright_version_mismatch: Playwright version mismatch: server version v1.64, client version v1.60. Use a Playwright 1.64.x client for this session (launch it with playwright_client "1.60" to get a matching server)." Compare `playwright_version` with your client's before you connect.
- **The fix is one field: your own version.** Sent with the installed client's version, Firefox started 1.60.0 and the connect worked in all 5 languages. Node and Python read it from the installed package, C# from the assembly; Java and Go set it next to the pinned dependency.
- **Rebrowser serves 1.64 only.** Without the field it started 1.64.102, and a 1.60 client got the same `428`. Asking for 1.60 was refused at launch: `400 unsupported_playwright_version`, supported 1.64. On Rebrowser use a 1.64 client.
- **CDP doesn't care about the version.** Chrome launched with `cdp: true` and the 1.60 client connected over CDP in every run ("Example Domain"). With a client outside the lists above, CDP is the way in on Chrome, Chromium, Edge, Brave, Opera and Yandex. Firefox, WebKit and Camoufox have only Playwright's protocol, and Rebrowser, Patchright and Whale don't take `cdp: true`.
- **The connect URL reads your version for you.** A real 1.64.1 client connected to Firefox, Rebrowser and Camoufox in 3.8, 3.2, 6.1 s, with no field set. A 1.52 client was refused at once on all three, and Playwright printed the reason: "400 unsupported_playwright_version: camoufox supports Playwright 1.56, 1.57, 1.58, 1.59, 1.60, 1.61, 1.62, 1.63, 1.64, client is 1.52". On 1.52, upgrade to 1.56 or later.
