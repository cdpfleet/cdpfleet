// .NET 8+, no packages needed.
// env: CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
using System.Diagnostics;
using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

const string Starter = "https://starter.cdpfleet.com";
const string Api = "https://cdpfleet.com";
var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
var proxy = Environment.GetEnvironmentVariable("PROXY_URL")!;
var http = new HttpClient();
var clock = Stopwatch.StartNew();
double At() => Math.Round(clock.Elapsed.TotalSeconds, 1);

// One launch request. Nobody connects in this case, so a launched session is ended by the caller.
async Task<(int Status, string? Error, string? RetryAfter, string? SessionId)> LaunchOnce(JsonObject extra, string k)
{
    var body = new JsonObject { ["headless"] = true, ["record"] = false, ["proxy"] = proxy };
    foreach (var (name, value) in extra) body[name] = value?.DeepClone();
    using var req = new HttpRequestMessage(HttpMethod.Post, $"{Starter}/chromium/session") { Content = JsonContent.Create(body) };
    req.Headers.Add("x-api-key", k);
    using var res = await http.SendAsync(req);
    JsonNode? j = null;
    try { j = JsonNode.Parse(await res.Content.ReadAsStringAsync()); } catch (JsonException) { }
    return ((int)res.StatusCode, j?["error"]?.GetValue<string>(),
        res.Headers.TryGetValues("retry-after", out var ra) ? ra.First() : null, j?["sessionId"]?.GetValue<string>());
}

// The retry client.
//   429 (your own limit: threads, launch rate, quotas) -> wait exactly Retry-After, then try again.
//   503 (the fleet is busy or full)                    -> wait Retry-After, doubling per try, plus up to 20 % jitter.
//   anything else that isn't 200 (400, 401, 403, 402)  -> don't retry: the same request gets the same answer.
//   Give up when the next wait would end past the deadline.
async Task<(string? SessionId, JsonArray Attempts)> LaunchWithRetry(JsonObject body, string k, double deadlineS = 30)
{
    var start = Stopwatch.StartNew();
    var attempts = new JsonArray();
    for (var n = 1; ; n++)
    {
        var r = await LaunchOnce(body, k);
        var a = new JsonObject { ["at_s"] = At(), ["status"] = r.Status, ["error"] = r.Error, ["retry_after"] = r.RetryAfter };
        attempts.Add(a);
        if (r.Status == 200) return (r.SessionId, attempts);
        var ra = r.RetryAfter is null ? 0 : double.Parse(r.RetryAfter, CultureInfo.InvariantCulture);
        double wait;
        if (r.Status == 429 && ra > 0) wait = ra;
        else if (r.Status == 503) wait = Math.Min((ra > 0 ? ra : 5) * Math.Pow(2, n - 1), 60) * (1 + Random.Shared.NextDouble() * 0.2);
        else { a["decision"] = "give up: not retryable"; return (null, attempts); }
        if (start.Elapsed.TotalSeconds + wait > deadlineS) { a["decision"] = "give up: deadline"; return (null, attempts); }
        a["decision"] = string.Format(CultureInfo.InvariantCulture, "wait {0:F1} s", wait);
        await Task.Delay(TimeSpan.FromSeconds(wait));
    }
}

async Task<HttpResponseMessage> Call(HttpMethod method, string path)
{
    var req = new HttpRequestMessage(method, $"{Api}{path}");
    req.Headers.Add("x-api-key", key);
    return await http.SendAsync(req);
}

async Task End(string id) => (await Call(HttpMethod.Delete, $"/v1/me/threads/{id}")).Dispose();

JsonObject Summary((string? SessionId, JsonArray Attempts) r) => new() { ["attempts"] = r.Attempts, ["got_session"] = r.SessionId is not null };

var output = new JsonObject { ["language"] = "csharp" };
var held = new List<string>();
try
{
    // 1. Use every thread of the plan.
    var me = JsonNode.Parse(await (await Call(HttpMethod.Get, "/v1/me")).Content.ReadAsStringAsync())!;
    var threads = me["subscription"]!["threads"]!.GetValue<int>();
    output["threads"] = threads;
    while (held.Count < threads)
    {
        var r = await LaunchWithRetry(new JsonObject(), key);
        if (r.SessionId is null) throw new Exception($"could not fill: {r.Attempts[^1]}");
        held.Add(r.SessionId);
    }
    output["filled"] = held.Count;

    // 2. With every thread busy and nothing about to end, a short deadline makes the client give up.
    var shortTry = await LaunchWithRetry(new JsonObject(), key, 2.5);
    if (shortTry.SessionId is not null) held.Add(shortTry.SessionId);
    var deadline = Summary(shortTry);
    deadline["deadline_s"] = 2.5;
    output["deadline"] = deadline;

    // 3. Another job finishes 3.5 s from now and frees a thread; meanwhile one more launch retries.
    var first = held[0];
    held.RemoveAt(0);
    double freedAt = 0;
    var freeing = Task.Run(async () => { await Task.Delay(3500); await End(first); freedAt = At(); });
    var extra = await LaunchWithRetry(new JsonObject(), key);
    await freeing;
    output["freed_at_s"] = freedAt;
    if (extra.SessionId is not null) held.Add(extra.SessionId);
    output["extra"] = Summary(extra);
}
finally
{
    foreach (var id in held) await End(id);
    held.Clear();
}

// 4. Answers that a retry can't fix: a bad option and a bad key, each tried once.
var badOption = await LaunchWithRetry(new JsonObject { ["memory"] = 5 }, key);
var badKey = await LaunchWithRetry(new JsonObject(), "cdpfleet_not_a_real_key");
foreach (var r in new[] { badOption, badKey }) if (r.SessionId is not null) await End(r.SessionId);
output["bad_option"] = new JsonObject { ["session_id"] = badOption.SessionId, ["attempts"] = badOption.Attempts };
output["bad_key"] = new JsonObject { ["session_id"] = badKey.SessionId, ["attempts"] = badKey.Attempts };

await Task.Delay(3000);
var left = JsonNode.Parse(await (await Call(HttpMethod.Get, "/v1/me/threads")).Content.ReadAsStringAsync())!;
output["threads_left"] = left["threads"]!.AsArray().Count;
output["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd");
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
