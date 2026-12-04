# What happens to your profile when a session ends badly: timeouts, kills and browser crashes

**Easy** · 2026-12-04 · Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/profile-after-a-bad-end)

> A persistent profile is saved when the session ends, not while it runs. We end a Chrome session five ways (close, idle timeout, kill, and two browser crashes) and relaunch each time to see which login cookie and localStorage value came back.

## The problem

A [persistent profile](https://cdpfleet.com/docs/profiles) is how a long-running login survives between sessions: launch with `"profile": "<name>"`, and the next launch starts where the last one ended. The [profiles case](https://cdpfleet.com/docs/cases/persistent-profiles) showed what a profile keeps after a clean `browser.close()`. But sessions don't always end cleanly: a script forgets to close and the idle timeout ends it, an operator kills it from the dashboard, the browser itself crashes. Is the work since the last clean save lost? We end one profile's sessions five different ways and look at what the next launch gets back.

## What we used, and why

| What | Why |
|---|---|
| `"profile": "case94-<lang>-<random>"` | One profile per run, on Chrome, deleted at the end. Every launch opens its page in `browser.contexts()[0]`, the profile's context. |
| A tagged login cookie and a localStorage value | Each session writes `login=<tag>` (a cookie with a 30-day expiry, like "Remember me") and `localStorage.cart = <tag>` on httpbin.org, tagged with how that session is about to end. The next launch reads them first, so it shows exactly what the previous end left. |
| `"inactivity_timeout": "20s"` | The session ends itself 20 s after the last activity: the "forgot to close" case, shortened. |
| `DELETE /v1/me/threads/{id}` | Ends a running session from outside, as the dashboard's stop button does. |
| `"cdp": true` and the CDP command `Browser.crash` | Crashes the session's browser process (only that browser; the node carries on). Sent right after the write, and again 35 s after it. |
| `GET /v1/me/profiles` | The profile's `version` (one more per save), `bytes` and `last_error`; we wait for the next version after each end. |
| `GET /v1/me/sessions` | Each session's `end_reason`. |

## How it works

1. Create the profile with a clean close (version 1).
2. Five sessions in turn, each with the same profile: read what the previous end left, write this session's tag, end the session (close; idle timeout; kill; crash right after the write; crash 35 s after it), and wait for the next saved version.
3. One more launch reads what the last crash left; then the profile is deleted.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-04):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_DEDICATED_API_KEY`, `PROXY_URL` (see [cases/README.md](../README.md#environment)).

## What we got

| How the session ended | end_reason | Saved | Login cookie next launch | localStorage next launch |
|---|---|---|---|---|
| browser.close() | client_closed | version 2, 42.8 KB, 2.1 s after the end | kept | kept |
| inactivity_timeout 20 s | inactivity_timeout | version 3, 48.4 KB, 22.5 s after the end | kept | kept |
| DELETE /v1/me/threads/{id} | killed_user | version 4, 52.3 KB, 2.2 s after the end | kept | kept |
| browser crash right after the write | local_browser_closed | version 5, 54.4 KB, 2.4 s after the end | kept | older value (kill) |
| browser crash 35 s after the write | local_browser_closed | version 6, 47.8 KB, 37.6 s after the end | kept | kept |
| Node or container crash (not reproduced) | — | no save: the profile stays at the version the session started from | — | — |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **A clean close, an idle timeout and a kill all save.** Each ended session produced the next profile version within seconds of ending (the idle one about 20 s after the last activity, as asked), and the next launch had both values from that session — in every run and language.
- **A browser crash saves too, but only what the browser had written to disk.** Both crashes ended `local_browser_closed` and produced a new version. What a crash keeps depends on what Chrome had already flushed: cookies and localStorage are written to disk on their own timers. With the crash right after the write, the localStorage value from that session was missing in all five runs (the profile had the previous session's value instead), and the cookie in one of the five (Java). The values written 35 s before the crash came back in every run.
- **A node or container crash saves nothing (not reproduced here).** The save happens on the node when the session ends; if the node itself goes down (or a session is still open when the node is replaced), there's no save, and the next launch starts from the version the session started with. Per the fleet's maintainers; we don't crash nodes to show it.
- **There's no save in the middle of a session.** A profile changes only when a session ends, so a two-hour session that loses its node loses two hours of state.
- **For long logins:** end sessions cleanly at milestones (after logging in, after a checkout) rather than keeping one session open for hours; each clean end is a save point. If something must survive a crash, give the browser half a minute after writing it, or keep your own copy with `storageState()` ([persisting logins](https://cdpfleet.com/docs/cases/persist-login)).
