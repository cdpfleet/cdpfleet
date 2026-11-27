# When the fleet is full: 503 capacity_full and Retry-After, vs your own 429 thread cap

**Easy** · 2026-11-27 · Chromium · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/shared-capacity-full)

> Three plans launch while the shared fleet is full. A shared plan gets `503 shared_capacity_full` with `Retry-After: 5` and waits as told; a Community launch is refused the same way; a dedicated plan keeps launching until its own 10 threads are used, and only then gets `429 threads_exceeded` with `Retry-After: 1`. Two different limits, two different fixes, in five languages.

## The problem

A launch can be refused for two different reasons, and they need different handling. Your plan has a thread cap: hit it and the answer is `429 threads_exceeded`, which only clears when one of your own sessions ends. Shared and Community plans also run on a shared fleet: when it is full the answer is `503` with `shared_capacity_full` or `community_capacity_full`, which clears on its own as capacity frees up. To show the `503` for real, the shared fleet's capacity was set to 3 threads for about 5 minutes on 2026-11-27 and filled, and these programs ran inside that window.

## What we used, and why

| What | Why |
|---|---|
| `POST https://starter.cdpfleet.com/chromium/session` | The launch request. The programs only read the answer (status, `error`, the `Retry-After` header and `in_use`); nobody connects, so each launched session is ended at once. |
| Three accounts | A shared plan (with your own proxy), the free Community plan (on the Community proxy) and a dedicated plan with 10 threads. |
| A retry that follows `Retry-After` | On a `503 …_capacity_full` wait the number of seconds in `Retry-After`, then try again; give up after 4 tries. |
| `DELETE /v1/me/threads/:id` | Ends a launched session and frees its thread; each program checks that nothing is left running. |

## How it works

1. Shared plan: launch; on `503` wait `Retry-After` seconds and launch again, at most 4 tries; record each answer and when it came.
2. Community plan: launch once on the Community proxy and record the answer.
3. Dedicated plan: launch until all 10 of its threads are in use, then launch one more and record the answer.
4. End every session and count the threads left running on each account.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-11-27):

- [Node.js](node.mjs) — node node.mjs (Node 20+, no packages)
- [Python](main.py) — pip install requests && python main.py
- [Java](Main.java) — Java 21 + gson 2.11.0
- [C#](Program.cs) — dotnet run (.NET 8+, no packages)
- [Go](main.go) — go run main.go (standard library only)

Environment: `CDPFLEET_API_KEY`, `COMMUNITY_API_KEY`, `CDPFLEET_DEDICATED_API_KEY`, `PROXY_URL` (see [cases/README.md](../README.md#environment)).

## What we got

| Language | Shared plan (4 tries, waiting Retry-After) | Community plan | Dedicated plan, 11th launch | Measured |
|---|---|---|---|---|
| node | 0.1 s: 503 shared_capacity_full, Retry-After 5 s · 5.2 s: 503 shared_capacity_full, Retry-After 5 s · 10.3 s: 503 shared_capacity_full, Retry-After 5 s · 15.4 s: 503 shared_capacity_full, Retry-After 5 s | 503 shared_capacity_full, Retry-After 5 s | 10/10 launched, then 429 threads_exceeded, Retry-After 1 s, in_use 10 | 2026-11-27 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **A full shared fleet answers `503 shared_capacity_full` with `Retry-After: 5`, and keeps answering it while it stays full.** In all five languages the shared plan's four launches, 5.0–5.1 s apart as `Retry-After` asked, were refused the same way. The fleet was held full for the whole window, so the program gave up after about 15 s, as written. With real capacity a slot comes back as shared sessions end. If the fleet stays full and shared launches are waiting, the longest-running shared session is not renewed at its next 15-minute lease mark ([sessions and billing](https://cdpfleet.com/docs/sessions)). In our own lease test on 2026-11-15 a launch refused this way got its slot 48 s into its retries, at that mark. That wait didn't fit in this case's 5-minute window, so it isn't reproduced here.
- **A Community launch got the shared refusal too: `503 shared_capacity_full`, `Retry-After: 5`.** Community sessions also run on the shared fleet, so when that is full they are refused by the same check. `503 community_capacity_full` with `Retry-After: 30` is the other "full": the Community plan's own capacity, shared by all Community users, being used up. It was **not reproduced live**: that would have meant filling the Community capacity as well, and it was left alone. The code and the meaning are in [/docs/errors](https://cdpfleet.com/docs/errors).
- **A dedicated plan was not refused by the full fleet; it ran into its own cap instead.** All 10 of its launches succeeded while shared launches were being turned away, and the 11th got `429 threads_exceeded` with `Retry-After: 1` and `in_use: 10`. That is the same answer case 76 got on a Community account at its 2 threads ([the SDK vs plain Playwright](https://cdpfleet.com/docs/cases/sdk-vs-plain-playwright)).
- **So handle them differently.** A `503 …_capacity_full` is about the fleet: wait `Retry-After` and try again, and keep trying for a while. A `429 threads_exceeded` is about your own plan: it clears only when one of your sessions ends, so free a thread (`DELETE /v1/me/threads/:id`) or queue the work, and a tight retry loop gains nothing. A `429 rate_limited` is a third case: too many launches a second, so slow down. The [SDKs](https://cdpfleet.com/docs/sdk) wait as `Retry-After` says on all of these except the daily and hourly quotas, for up to 120 s by default.
- **Nothing was left running.** Every program ended the sessions it launched, and each account had 0 threads in use at the end.
