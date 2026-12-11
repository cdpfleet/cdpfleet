# Community plan: the included proxy

On the free [Community plan](https://cdpfleet.com/docs/pricing#community) the proxy is included: leave `proxy` out and every connection leaves through a residential IP somewhere in the world, a different one each time. Country choice and sticky sessions aren't available on it at the moment — for a fixed country or a sticky IP, use your own proxy or the cdpfleet residential proxy. Shared by all Community users, so slower at peak times.

- [Node.js](node/example.mjs)
- [Python](python/example.py)
- [Java](java/Example.java)
- [C#](csharp/Program.cs)
- [Go](go/main.go)

Set `CDPFLEET_API_KEY` and replace the placeholder proxy with yours. Install the client named at the top of each file.
