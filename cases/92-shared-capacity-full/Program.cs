// .NET 8+, no packages needed.
// env: CDPFLEET_API_KEY (a shared plan), COMMUNITY_API_KEY (the free Community plan),
//      CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

const string Starter = "https://starter.cdpfleet.com";
const string Api = "https://cdpfleet.com";
var proxy = Environment.GetEnvironmentVariable("PROXY_URL")!;
var http = new HttpClient();
var clock = Stopwatch.StartNew();
double At() => Math.Round(clock.Elapsed.TotalSeconds, 1);

// One launch request; the answer is all we look at (nobody connects, so the session is ended right after).
async Task<JsonObject> Launch(string key, bool withProxy)
{
    var body = new JsonObject { ["headless"] = true, ["record"] = false };
    if (withProxy) body["proxy"] = proxy;
    using var req = new HttpRequestMessage(HttpMethod.Post, $"{Starter}/chromium/session") { Content = JsonContent.Create(body) };
    req.Headers.Add("x-api-key", key);
    using var res = await http.SendAsync(req);
    JsonNode? j = null;
    try { j = JsonNode.Parse(await res.Content.ReadAsStringAsync()); } catch (JsonException) { }
    return new JsonObject
    {
        ["status"] = (int)res.StatusCode,
        ["error"] = j?["error"]?.GetValue<string>(),
        ["retry_after"] = res.Headers.TryGetValues("retry-after", out var ra) ? ra.First() : null,
        ["in_use"] = j?["in_use"]?.GetValue<int>(),
        ["session_id"] = j?["sessionId"]?.GetValue<string>(),
    };
}

async Task<HttpResponseMessage> Call(HttpMethod method, string key, string path)
{
    var req = new HttpRequestMessage(method, $"{Api}{path}");
    req.Headers.Add("x-api-key", key);
    return await http.SendAsync(req);
}
async Task End(string key, string id) => (await Call(HttpMethod.Delete, key, $"/v1/me/threads/{id}")).Dispose();
async Task<int> ThreadsLeft(string key) =>
    JsonNode.Parse(await (await Call(HttpMethod.Get, key, "/v1/me/threads")).Content.ReadAsStringAsync())!["threads"]!.AsArray().Count;

string Str(JsonObject a, string k) => a[k]?.GetValue<string>() ?? "";
int Status(JsonObject a) => a["status"]!.GetValue<int>();

// What a client should do with each answer.
string Meaning(JsonObject a) => (Status(a), Str(a, "error")) switch
{
    (200, _) => "launched",
    (503, var e) when e.EndsWith("capacity_full") => "the fleet is full: wait Retry-After and try again",
    (429, "threads_exceeded") => "your own plan is at its thread cap: end a session or wait for one",
    (429, "rate_limited") => "too many launches a second: slow down",
    _ => "other",
};
JsonObject Describe(JsonObject a) => new()
{
    ["status"] = Status(a), ["error"] = a["error"]?.DeepClone(), ["retry_after"] = a["retry_after"]?.DeepClone(), ["meaning"] = Meaning(a),
};

// 1. A shared plan: launch, and on a full fleet wait as Retry-After says, at most 4 tries.
async Task<JsonObject> SharedPlan()
{
    var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
    var attempts = new JsonArray();
    JsonObject last = null!;
    for (var i = 0; i < 4; i++)
    {
        last = await Launch(key, true);
        var d = Describe(last);
        d["at_s"] = At();
        attempts.Add(d);
        if (Status(last) == 200) { await End(key, Str(last, "session_id")); break; }
        if (!(Status(last) == 503 && Str(last, "retry_after") != "")) break;
        if (i < 3) await Task.Delay(TimeSpan.FromSeconds(double.Parse(Str(last, "retry_after"))));
    }
    return new JsonObject { ["attempts"] = attempts, ["got_session"] = Status(last) == 200, ["threads_left"] = await ThreadsLeft(key) };
}

// 2. The free Community plan, on the Community proxy (no proxy given): one launch.
async Task<JsonObject> CommunityPlan()
{
    var key = Environment.GetEnvironmentVariable("COMMUNITY_API_KEY")!;
    var a = await Launch(key, false);
    if (Status(a) == 200) await End(key, Str(a, "session_id"));
    var d = Describe(a);
    d["threads_left"] = await ThreadsLeft(key);
    return d;
}

// 3. A dedicated plan: fill its own threads, then ask for one more.
async Task<JsonObject> DedicatedPlan()
{
    var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
    var me = JsonNode.Parse(await (await Call(HttpMethod.Get, key, "/v1/me")).Content.ReadAsStringAsync())!;
    var threads = me["subscription"]!["threads"]!.GetValue<int>();
    var held = new List<string>();
    try
    {
        while (held.Count < threads)
        {
            var a = await Launch(key, true);
            if (Status(a) == 200) held.Add(Str(a, "session_id"));
            else if (Status(a) == 429 && Str(a, "error") == "rate_limited") await Task.Delay(TimeSpan.FromSeconds(double.TryParse(Str(a, "retry_after"), out var s) ? s : 1));
            else throw new Exception($"hold {Status(a)} {Str(a, "error")}");
            await Task.Delay(300);
        }
        var over = await Launch(key, true);
        if (Status(over) == 200) held.Add(Str(over, "session_id"));
        var d = Describe(over);
        d["in_use"] = over["in_use"]?.DeepClone();
        return new JsonObject { ["threads"] = threads, ["held"] = Math.Min(held.Count, threads), ["over_cap"] = d };
    }
    finally
    {
        foreach (var id in held) await End(key, id);
    }
}

var output = new JsonObject { ["language"] = "csharp" };
output["shared"] = await SharedPlan();
output["community"] = await CommunityPlan();
var ded = await DedicatedPlan();
await Task.Delay(3000);
ded["threads_left"] = await ThreadsLeft(Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!);
output["dedicated"] = ded;
output["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd");
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
