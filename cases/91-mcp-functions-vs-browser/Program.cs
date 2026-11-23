// dotnet add package ModelContextProtocol --version 2.3.0
// env: CDPFLEET_API_KEY, PROXY_URL
using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;

var mcp = new Uri("https://cdpfleet.com/mcp");
const string Api = "https://cdpfleet.com";
var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
var proxy = Environment.GetEnvironmentVariable("PROXY_URL")!;
var since = DateTime.UtcNow.AddMinutes(-1).ToString("o");
var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
http.DefaultRequestHeaders.Add("x-api-key", key);

// The same two reads both ways: the page as text, plus a few values picked by CSS selector.
var targets = new (string Name, string Url, (string Key, string Css)[] Pick)[]
{
    ("book", "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html", new[] { ("title", "h1"), ("price", ".price_color"), ("stock", ".availability") }),
    ("wikipedia", "https://en.wikipedia.org/wiki/Web_scraping", new[] { ("title", "h1"), ("updated", "#footer-info-lastmod") }),
};
// evaluate calls an arrow function given as text.
static string PickIn((string Key, string Css)[] pick) =>
    "() => { const q = (s) => document.querySelector(s)?.textContent.trim() ?? null; return { "
    + string.Join(", ", pick.Select(p => $"{p.Key}: q({JsonSerializer.Serialize(p.Css)})")) + " }; }";

// One MCP session over Streamable HTTP; a script authenticates with its API key as a bearer token.
Task<McpClient> Connect() => McpClient.CreateAsync(new HttpClientTransport(new HttpClientTransportOptions
{
    Endpoint = mcp,
    TransportMode = HttpTransportMode.StreamableHttp,
    AdditionalHeaders = new Dictionary<string, string> { ["Authorization"] = $"Bearer {key}" },
    OwnsSession = true,
}));

async Task<(string Text, bool Error)> Call(McpClient client, List<Dictionary<string, object?>> log, string name, Dictionary<string, object?>? args = null)
{
    var sw = Stopwatch.StartNew();
    var r = await client.CallToolAsync(name, args ?? new Dictionary<string, object?>());
    var text = string.Join("\n", r.Content.OfType<TextContentBlock>().Select(c => c.Text));
    lock (log) log.Add(new() { ["tool"] = name, ["ms"] = sw.ElapsedMilliseconds, ["error"] = r.IsError == true });
    return (text, r.IsError == true);
}

// A shared proxy drops the odd connection: one retry of a failed page load.
async Task<(string Text, bool Error)> Retried(McpClient client, List<Dictionary<string, object?>> log, string name, Dictionary<string, object?> args)
{
    var r = await Call(client, log, name, args);
    return r.Error ? await Call(client, log, name, args) : r;
}

// The account's history: a Function call is a "function:scrape" record, a browser its own session.
// Billed thread-seconds = (ended_at - started_at) × weight.
async Task<List<(string Engine, int Weight, double ThreadSeconds)>> History(Func<JsonElement, bool> match)
{
    for (var i = 0; i < 30; i++)
    {
        var body = await http.GetStringAsync($"{Api}/v1/me/sessions?limit=200&from={Uri.EscapeDataString(since)}");
        var found = JsonDocument.Parse(body).RootElement.GetProperty("sessions").EnumerateArray().Where(match).ToList();
        if (found.Count > 0 && found.All(s => s.GetProperty("ended_at").ValueKind == JsonValueKind.String))
            return found.Select(s =>
            {
                var w = s.GetProperty("weight").GetInt32();
                var ms = (s.GetProperty("ended_at").GetDateTime() - s.GetProperty("started_at").GetDateTime()).TotalMilliseconds;
                return (s.GetProperty("engine").GetString()!, w, Math.Round(ms * w / 100) / 10);
            }).ToList();
        await Task.Delay(2000);
    }
    return new();
}
static double Total(List<(string Engine, int Weight, double ThreadSeconds)> records) => Math.Round(records.Sum(r => r.ThreadSeconds) * 10) / 10;

static string FirstLine(string s) => s.Split('\n')[0];
static JsonElement Json(string s) => JsonDocument.Parse(s).RootElement;
var sessionRe = new Regex("session ([0-9a-f-]{36})");
Dictionary<string, object?> LaunchArgs() => new() { ["browser"] = "chromium", ["headless"] = true, ["proxy"] = proxy, ["record"] = false };

// ---- 1. Functions: one scrape call per page, no browser to drive.
async Task<Dictionary<string, object?>> Functions()
{
    var log = new List<Dictionary<string, object?>>();
    var reads = new List<Dictionary<string, object?>>();
    DateTime start, end;
    long wall;
    await using (var client = await Connect())
    {
        start = DateTime.UtcNow;
        var sw = Stopwatch.StartNew();
        foreach (var t in targets)
        {
            var (text, _) = await Retried(client, log, "scrape", new()
            {
                ["url"] = t.Url, ["formats"] = new[] { "markdown" }, ["extract"] = t.Pick.ToDictionary(p => p.Key, p => p.Css),
            });
            // "200 <url>\n\nextract: {…}\n\n--- markdown ---\n…"
            var m = Regex.Match(text, @"extract: (\{[\s\S]*?\n\})");
            var parts = text.Split("--- markdown ---\n", 2);
            reads.Add(new()
            {
                ["page"] = t.Name, ["status"] = text.Split(' ')[0], ["picked"] = m.Success ? Json(m.Groups[1].Value) : null,
                ["text_chars"] = parts.Length > 1 ? parts[1].Length : 0,
            });
        }
        wall = sw.ElapsedMilliseconds;
        end = DateTime.UtcNow;
    }
    var billed = await History(s => s.GetProperty("engine").GetString() == "function:scrape"
        && s.GetProperty("started_at").GetDateTime().ToUniversalTime() >= start.AddSeconds(-1)
        && s.GetProperty("started_at").GetDateTime().ToUniversalTime() <= end);
    return new() { ["reads"] = reads, ["wall_ms"] = wall, ["records"] = billed.Count, ["thread_seconds"] = Total(billed), ["calls"] = log };
}

// ---- 2. Driving a browser: launch, then navigate + evaluate + snapshot per page, then close.
// pauseMs stands in for the model thinking between tool calls; the browser is billed meanwhile.
async Task<Dictionary<string, object?>> Browser(int pauseMs)
{
    var log = new List<Dictionary<string, object?>>();
    var reads = new List<Dictionary<string, object?>>();
    string launched, sid;
    bool closed;
    long wall;
    await using (var client = await Connect())
    {
        var sw = Stopwatch.StartNew();
        launched = (await Call(client, log, "launch_browser", LaunchArgs())).Text;
        sid = sessionRe.Match(launched).Groups[1].Value;
        foreach (var t in targets)
        {
            await Task.Delay(pauseMs);
            var nav = await Retried(client, log, "navigate", new() { ["url"] = t.Url });
            await Task.Delay(pauseMs);
            var picked = Json((await Call(client, log, "evaluate", new() { ["expression"] = PickIn(t.Pick) })).Text);
            await Task.Delay(pauseMs);
            var snap = (await Call(client, log, "snapshot")).Text;
            reads.Add(new() { ["page"] = t.Name, ["status"] = nav.Text.Split(' ')[0], ["picked"] = picked, ["text_chars"] = snap.Length });
        }
        await Task.Delay(pauseMs);
        closed = (await Call(client, log, "close_browser")).Text.StartsWith($"Session {sid} ended");
        wall = sw.ElapsedMilliseconds;
    }
    var billed = await History(s => s.GetProperty("session_id").GetString() == sid);
    return new()
    {
        ["pause_ms"] = pauseMs, ["session_id"] = sid, ["launched"] = launched.Split(". ")[0], ["closed"] = closed, ["reads"] = reads, ["wall_ms"] = wall,
        ["engine"] = billed.Count > 0 ? billed[0].Engine : null, ["weight"] = billed.Count > 0 ? billed[0].Weight : null,
        ["thread_seconds"] = Total(billed), ["calls"] = log,
    };
}

// ---- 3. Two agents on one key, each in its own MCP session, each with its own named browser.
async Task<(string Name, McpClient Client, List<Dictionary<string, object?>> Log, string SessionId, bool AsNamed, JsonElement Seen)> Agent(string name, string url)
{
    var log = new List<Dictionary<string, object?>>();
    var client = await Connect();
    var args = LaunchArgs();
    args["browser_name"] = name;
    var launched = (await Call(client, log, "launch_browser", args)).Text;
    await Retried(client, log, "navigate", new() { ["url"] = url, ["browser_name"] = name });
    var seen = Json((await Call(client, log, "evaluate", new() { ["expression"] = "({ url: location.href, title: document.title })", ["browser_name"] = name })).Text);
    return (name, client, log, sessionRe.Match(launched).Groups[1].Value, launched.Contains($"as \"{name}\""), seen);
}

async Task<Dictionary<string, object?>> Named()
{
    var both = await Task.WhenAll(Agent("research", targets[0].Url), Agent("checkout", targets[1].Url));
    var (a, b) = (both[0], both[1]);
    var mcpSessions = new HashSet<string?> { a.Client.SessionId, b.Client.SessionId };
    // Without browser_name, a tool drives "default" — which neither agent launched.
    var unnamed = await Call(b.Client, b.Log, "navigate", new() { ["url"] = targets[0].Url });
    var during = Json((await Call(a.Client, a.Log, "account")).Text).GetProperty("live_sessions").GetInt32();
    var closed = new Dictionary<string, object?>();
    foreach (var x in both)
        closed[x.Name] = (await Call(x.Client, x.Log, "close_browser", new() { ["browser_name"] = x.Name })).Text.StartsWith($"Session {x.SessionId} ended");
    // The live count follows the router's view of the key: read it until both are gone (up to 15 s).
    var sw = Stopwatch.StartNew();
    var after = -1;
    for (var i = 0; i < 15; i++)
    {
        after = Json((await Call(a.Client, a.Log, "account")).Text).GetProperty("live_sessions").GetInt32();
        if (after == 0) break;
        await Task.Delay(1000);
    }
    long? zeroAfter = after == 0 ? sw.ElapsedMilliseconds : null;
    foreach (var x in both) await x.Client.DisposeAsync();
    var billed = new Dictionary<string, object?>();
    foreach (var x in both) billed[x.Name] = Total(await History(s => s.GetProperty("session_id").GetString() == x.SessionId));
    return new()
    {
        ["agents"] = both.Select(x => new Dictionary<string, object?> { ["browser_name"] = x.Name, ["as_named"] = x.AsNamed, ["session_id"] = x.SessionId, ["seen"] = x.Seen, ["calls"] = x.Log }).ToList(),
        ["distinct_mcp_sessions"] = mcpSessions.Count,
        ["distinct_browser_sessions"] = new HashSet<string> { a.SessionId, b.SessionId }.Count,
        ["unnamed"] = new Dictionary<string, object?> { ["error"] = unnamed.Error, ["text"] = FirstLine(unnamed.Text) },
        ["live_sessions_during"] = during,
        ["closed"] = closed,
        ["live_sessions_after"] = after,
        ["live_zero_after_ms"] = zeroAfter,
        ["thread_seconds"] = billed,
    };
}

var fns = await Functions();
var fast = await Browser(0);
var paced = await Browser(3000);
var two = await Named();
Console.WriteLine(JsonSerializer.Serialize(new Dictionary<string, object?> { ["language"] = "csharp", ["functions"] = fns, ["browser"] = fast, ["browser_paced"] = paced, ["named"] = two, ["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd") },
    new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
