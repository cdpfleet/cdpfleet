# Retrying a browser API the right way: 429 vs 503 and Retry-After

**Easy** · 2026-11-30 · Chromium · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/retry-429-vs-503)

> A 30-line retry client in five languages. A `429` means your own limit: wait exactly `Retry-After` and try again. A `503` means the fleet is busy or full: wait `Retry-After`, back off and add jitter. Anything else, such as a bad option or a bad key, is not retried. Measured on a real plan with every thread in use.

## The problem

Launches get refused, and a retry loop that treats every refusal the same either hammers the API or gives up too early. The answer already says what to do: the status code says whose limit it is, and `Retry-After` says how long to wait. This case writes one small client that follows those rules and runs it against a dedicated plan with all 10 of its threads in use.

## What we used, and why

| What | Why |
|---|---|
| `POST https://starter.cdpfleet.com/chromium/session` | The launch request. The programs only read the answer (status, `error` and the `Retry-After` header); nobody connects, so each launched session is ended again. |
| A retry client | `429` → wait exactly `Retry-After`. `503` → wait `Retry-After`, doubling per try, plus up to 20 % jitter. Any other refusal → stop. Stop too when the next wait would end past a deadline. |
| A dedicated plan with 10 threads | Its own thread cap is the `429` the programs run into. |
| `DELETE /v1/me/threads/:id` | Frees a thread: the "other job finishing" in step 3, and the clean-up at the end. |

## How it works

1. Launch until every thread of the plan is in use.
2. Launch once more with a 2.5 s deadline and nothing about to end: the client waits as told, then gives up.
3. Start a timer that ends one session 3.5 s later, and launch once more with a 30 s deadline: the client waits as told until the thread is free.
4. Launch with a bad option (`memory: 5`) and with a bad key: one try each, no retry.
5. End every session and count the threads left running.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-11-30):

- [Node.js](node.mjs) — node node.mjs (Node 20+, no packages)
- [Python](main.py) — pip install requests && python main.py
- [Java](Main.java) — Java 21 + gson 2.11.0
- [C#](Program.cs) — dotnet run (.NET 8+, no packages)
- [Go](main.go) — go run main.go (standard library only)

Environment: `CDPFLEET_DEDICATED_API_KEY`, `PROXY_URL` (see [cases/README.md](../README.md#environment)).

## What we got

| Language | All threads busy, 2.5 s deadline | All threads busy, one freed by another job | Bad option / bad key | Measured |
|---|---|---|---|---|
| node | 4.4 s: 429 threads_exceeded (Retry-After 1), wait 1.0 s · 5.4 s: 429 threads_exceeded (Retry-After 1), wait 1.0 s · 6.4 s: 429 threads_exceeded (Retry-After 1), give up: deadline | 6.5 s: 429 threads_exceeded (Retry-After 1), wait 1.0 s · 7.5 s: 429 threads_exceeded (Retry-After 1), wait 1.0 s · 8.5 s: 429 threads_exceeded (Retry-After 1), wait 1.0 s · 9.6 s: 429 threads_exceeded (Retry-After 1), wait 1.0 s · 10.8 s: 200 (thread freed at 10 s) | 400 invalid_memory, 1 try, give up: not retryable / 401 invalid_api_key, 1 try, give up: not retryable | 2026-11-30 |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **`429 threads_exceeded` comes with `Retry-After: 1`, and waiting exactly that long is enough.** With all 10 threads in use, every refusal in all five languages said `Retry-After: 1`, and the client tried again 1.0–1.7 s later. It never sent a request sooner than it was told to.
- **A deadline turns "wait" into "give up" cleanly.** With nothing about to end and a 2.5 s deadline, each language made 3 tries in 2.0–2.2 s and stopped, because the next 1 s wait would have run past the deadline. Pick the deadline from what the caller can afford, not from the error: the same rule also stops a client in front of a long `Retry-After`.
- **When another job frees a thread, the waiting launch gets it on its own.** One session was ended with `DELETE /v1/me/threads/:id` 3.5 s into the retries. The client launched 0.7–1.8 s after the delete returned, after 4–5 refusals in all. One more `429` can still come right after the delete: the freed thread takes about a second to count. The client needs no special case for that; it just waits `Retry-After` again.
- **A bad request is not retried.** `memory: 5` got `400 invalid_memory` and a made-up key got `401 invalid_api_key`, one try each in every language. The same request would get the same answer, so a retry only adds load. The client stops on any refusal that isn't a `429` or a `503`.
- **A `503` is the fleet, not you, so the client backs off harder.** It wasn't reproduced here; nothing was shrunk to cause one. [Case 92](https://cdpfleet.com/docs/cases/shared-capacity-full) measured it on 2026-11-27: `503 shared_capacity_full` with `Retry-After: 5` while the shared fleet was full. For that answer the client waits 5 s, then 10 s, then 20 s (at most 60 s), each with up to 20 % extra. The doubling eases off while the fleet stays full, and the jitter keeps many waiting clients from all coming back in the same second.
- **The [SDKs](https://cdpfleet.com/docs/sdk) already do most of this.** They wait as `Retry-After` says on these refusals, except the daily and hourly quotas, for up to 120 s by default. The client here is for calling the HTTP API directly, or for seeing what the SDKs do for you.
- **Nothing was left running.** Every program ended the sessions it launched, and the plan had 0 threads in use at the end.
