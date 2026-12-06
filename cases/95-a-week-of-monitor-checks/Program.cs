// .NET 9, no packages. env: CDPFLEET_API_KEY (a paid plan: monitors aren't on Community)
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
const string Api = "https://cdpfleet.com";
const string LivePage = "https://api.coinbase.com/v2/prices/BTC-USD/spot"; // a public price that moves every few seconds
const int MaxRuns = 4; // checks to trigger at most in the live part while waiting for a change
var http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };

async Task<(int Status, JsonObject Json)> Call(HttpMethod method, string path, JsonNode? body = null)
{
    var req = new HttpRequestMessage(method, Api + path);
    req.Headers.Add("x-api-key", key);
    if (body != null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
    var res = await http.SendAsync(req);
    var text = await res.Content.ReadAsStringAsync();
    JsonObject json;
    try { json = JsonNode.Parse(text)!.AsObject(); } catch { json = new JsonObject(); }
    return ((int)res.StatusCode, json);
}

long Ms(string iso) => DateTimeOffset.Parse(iso, null, System.Globalization.DateTimeStyles.RoundtripKind).ToUnixTimeMilliseconds();
double R1(double x) => Math.Round(x * 10, MidpointRounding.AwayFromZero) / 10;

// Every change a monitor recorded, oldest first (the API pages newest first, 200 at a time).
async Task<List<JsonObject>> AllChanges(string id)
{
    var output = new List<JsonObject>();
    string? cursor = null;
    while (true)
    {
        var q = "?limit=200" + (cursor != null ? "&cursor=" + Uri.EscapeDataString(cursor) : "");
        var page = (await Call(HttpMethod.Get, $"/v1/monitors/{id}/changes{q}")).Json;
        var ch = page["changes"]!.AsArray();
        foreach (var c in ch) output.Add(c!.AsObject());
        if (ch.Count < 200) { output.Reverse(); return output; }
        cursor = page["next_cursor"]?.GetValue<string>();
    }
}

// The lines a change added, on one line: what the page said after it.
string Added(string preview)
{
    var lines = preview.Split('\n').Where(l => l.StartsWith('+') && !l.StartsWith("+++")).Select(l => l[1..].Trim());
    var s = string.Join(" | ", lines);
    return s.Length > 120 ? s[..120] : s;
}

JsonObject Change(JsonObject c) => new() { ["at"] = c["at"]!.GetValue<string>(), ["added"] = Added(c["preview"]!.GetValue<string>()) };

var output = new JsonObject();

// 1. The report: every monitor on the account, what it checked and what it caught.
var monitors = (await Call(HttpMethod.Get, "/v1/monitors")).Json["monitors"]!.AsArray();
var week = new JsonObject();
var report = new JsonArray();
var created = new List<string>();
foreach (var mv in monitors)
{
    var m = mv!.AsObject();
    var changes = await AllChanges(m["monitor_id"]!.GetValue<string>());
    var perDay = new SortedDictionary<string, int>(StringComparer.Ordinal);
    foreach (var c in changes) { var d = c["at"]!.GetValue<string>()[..10]; perDay[d] = perDay.GetValueOrDefault(d) + 1; }
    var hours = (Ms(m["last_run_at"]!.GetValue<string>()) - Ms(m["created_at"]!.GetValue<string>())) / 3600000.0;
    var perDayJson = new JsonObject();
    foreach (var (d, n) in perDay) perDayJson[d] = n;
    report.Add(new JsonObject
    {
        ["url"] = m["url"]?.DeepClone(), ["selector"] = m["selector"]?.DeepClone(), ["every"] = m["every"]?.DeepClone(),
        ["created_at"] = m["created_at"]?.DeepClone(), ["hours_watched"] = R1(hours), ["checks"] = m["checks"]?.DeepClone(),
        ["changes"] = m["changes"]?.DeepClone(), ["changes_listed"] = changes.Count, ["changes_per_day"] = perDayJson,
        ["last_status"] = m["last_status"]?.DeepClone(), ["last_error"] = m["last_error"]?.DeepClone(),
        ["first_change"] = changes.Count > 0 ? Change(changes[0]) : null,
        ["last_change"] = changes.Count > 0 ? Change(changes[^1]) : null,
    });
    created.Add(m["created_at"]!.GetValue<string>());
}
week["monitors"] = report;

// What the checks cost: each one is a function:scrape session in the account's history.
if (monitors.Count > 0)
{
    created.Sort(StringComparer.Ordinal);
    var from = created[0];
    // up to a minute after the monitors' latest check, so checks run by hand afterwards don't count
    var latest = monitors.Max(mv => Ms(mv!["last_run_at"]!.GetValue<string>()));
    var to = DateTimeOffset.FromUnixTimeMilliseconds(latest + 60000).UtcDateTime.ToString("o");
    var sessions = new List<JsonObject>();
    while (true)
    {
        var page = (await Call(HttpMethod.Get, $"/v1/me/sessions?from={Uri.EscapeDataString(from)}&to={Uri.EscapeDataString(to)}&limit=1000")).Json["sessions"]!.AsArray();
        foreach (var s in page) sessions.Add(s!.AsObject());
        if (page.Count < 1000) break;
        to = page[^1]!["started_at"]!.GetValue<string>(); // newest first: continue before the oldest one
    }
    var ends = new SortedDictionary<string, int>(StringComparer.Ordinal);
    double threadSeconds = 0;
    var count = 0;
    foreach (var s in sessions)
    {
        var end = s["ended_at"]?.GetValue<string>();
        if (s["engine"]?.GetValue<string>() != "function:scrape" || end == null) continue;
        count++;
        var reason = s["end_reason"]!.GetValue<string>();
        ends[reason] = ends.GetValueOrDefault(reason) + 1;
        threadSeconds += (Ms(end) - Ms(s["started_at"]!.GetValue<string>())) / 1000.0 * s["weight"]!.GetValue<double>();
    }
    var endsJson = new JsonObject();
    foreach (var (r, n) in ends) endsJson[r] = n;
    week["billing"] = new JsonObject
    {
        ["from"] = from, ["scrape_sessions"] = count, ["end_reasons"] = endsJson,
        ["thread_seconds"] = Math.Round(threadSeconds, MidpointRounding.AwayFromZero),
        ["thread_seconds_per_check"] = count > 0 ? R1(threadSeconds / count) : null,
    };
}
output["week"] = week;

// 2. Live: a fresh monitor on a page that moves, checked by hand until it reports a change, then deleted.
var createdRes = await Call(HttpMethod.Post, "/v1/monitors", new JsonObject { ["url"] = LivePage, ["format"] = "text", ["every"] = "1h" });
var id = createdRes.Json["monitor_id"]?.GetValue<string>();
var live = new JsonObject { ["create_status"] = createdRes.Status };
var runs = new JsonArray();
try
{
    for (var n = 1; n <= MaxRuns; n++)
    {
        var before = (await Call(HttpMethod.Get, $"/v1/monitors/{id}")).Json["checks"]?.GetValue<int>();
        var run = await Call(HttpMethod.Post, $"/v1/monitors/{id}/run");
        var t0 = DateTime.UtcNow;
        JsonObject m;
        do { await Task.Delay(500); m = (await Call(HttpMethod.Get, $"/v1/monitors/{id}")).Json; }
        while (m["checks"]?.GetValue<int>() == before && (DateTime.UtcNow - t0).TotalSeconds < 90);
        runs.Add(new JsonObject
        {
            ["n"] = n, ["run_status"] = run.Status, ["status"] = m["last_status"]?.DeepClone(), ["error"] = m["last_error"]?.DeepClone(),
            ["seconds"] = R1((DateTime.UtcNow - t0).TotalSeconds),
        });
        if (m["last_status"]?.GetValue<string>() == "changed") break;
        await Task.Delay(5000);
    }
    var changes = await AllChanges(id!);
    live["changes"] = changes.Count;
    live["change_added"] = changes.Count > 0 ? Regex.Replace(Added(changes[0]["preview"]!.GetValue<string>()), "[0-9]", "0") : null; // the price itself varies
}
finally
{
    live["deleted"] = new JsonObject
    {
        ["status"] = (await Call(HttpMethod.Delete, $"/v1/monitors/{id}")).Status,
        ["get_after"] = (await Call(HttpMethod.Get, $"/v1/monitors/{id}")).Status,
    };
}
live["runs"] = runs;
output["live"] = live;

output["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd");
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
