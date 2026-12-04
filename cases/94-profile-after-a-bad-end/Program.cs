// dotnet add package Microsoft.Playwright --version 1.60.0
// env: CDPFLEET_DEDICATED_API_KEY, PROXY_URL
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Playwright;

var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
var proxy = Environment.GetEnvironmentVariable("PROXY_URL")!;
var name = $"case94-csharp-{Convert.ToHexString(RandomNumberGenerator.GetBytes(4)).ToLowerInvariant()}"; // one profile per run
const string Site = "https://httpbin.org/html";
// The ways a session ends, in order. Each launch first reads what the previous end left, then writes its own values.
(string End, string How, bool Cdp, string? Idle, int CrashAfter)[] ends =
[
    ("close", "browser.close()", false, null, 0),
    ("idle", "inactivity_timeout 20 s", false, "20s", 0),
    ("kill", "DELETE /v1/me/threads/{id}", false, null, 0),
    ("crash_now", "browser crash right after the write", true, null, 0),
    ("crash_after_35s", "browser crash 35 s after the write", true, null, 35),
];
// A login cookie (with an expiry, as "Remember me" sets) and a localStorage value, both tagged.
const string WriteJs = "(tag) => { document.cookie = `login=${tag}; max-age=2592000; path=/`; localStorage.setItem('cart', tag); }";
const string ReadJs = "() => ({ cookie: (document.cookie.match(/(?:^|; )login=([^;]+)/) || [])[1] ?? null, local: localStorage.getItem('cart') })";

var http = new HttpClient();
http.DefaultRequestHeaders.Add("x-api-key", key);

async Task<(int Status, JsonNode? Body)> Api(HttpMethod method, string path)
{
    var res = await http.SendAsync(new HttpRequestMessage(method, $"https://cdpfleet.com{path}"));
    var text = await res.Content.ReadAsStringAsync();
    try { return ((int)res.StatusCode, JsonNode.Parse(text)); } catch (JsonException) { return ((int)res.StatusCode, null); }
}

async Task<JsonNode?> ProfileInfo() =>
    (await Api(HttpMethod.Get, "/v1/me/profiles")).Body?["profiles"]?.AsArray().FirstOrDefault(p => (string?)p?["name"] == name);

// The node saves the profile once the session's browser has exited: wait for the next version.
async Task<JsonNode?> WaitForVersion(int version, Stopwatch since)
{
    for (var i = 0; i < 90; i++)
    {
        var p = await ProfileInfo();
        if (p is not null && (int)p["version"]! >= version && !(bool)p["in_use"]!)
            return new JsonObject { ["version"] = (int)p["version"]!, ["bytes"] = (long)p["bytes"]!, ["last_error"] = p["last_error"]?.DeepClone(), ["save_s"] = Math.Round(since.Elapsed.TotalSeconds, 1) };
        await Task.Delay(2000);
    }
    return null;
}

async Task<string?> EndReason(string sessionId)
{
    for (var i = 0; i < 15; i++)
    {
        var s = (await Api(HttpMethod.Get, "/v1/me/sessions?limit=50")).Body?["sessions"]?.AsArray().FirstOrDefault(x => (string?)x?["session_id"] == sessionId);
        if (s?["end_reason"] is JsonNode r) return (string?)r;
        await Task.Delay(2000);
    }
    return null;
}

// Launch Chrome with the profile; a just-ended session can hold the profile or the fleet can be full for a moment.
async Task<(string Id, IBrowser Browser, IPage Page)> Launch(IPlaywright pw, bool cdp = false, string? idle = null)
{
    var req = new JsonObject { ["proxy"] = proxy, ["headless"] = true, ["profile"] = name };
    if (cdp) req["cdp"] = true;
    if (idle is not null) req["inactivity_timeout"] = idle;
    for (var attempt = 1; ; attempt++)
    {
        var res = await http.PostAsync("https://starter.cdpfleet.com/chrome/session", new StringContent(req.ToJsonString(), Encoding.UTF8, "application/json"));
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        if (res.IsSuccessStatusCode)
        {
            var headers = new Dictionary<string, string> { ["x-api-key"] = key };
            var browser = cdp
                ? await pw.Chromium.ConnectOverCDPAsync((string)body["cdpUrl"]!, new BrowserTypeConnectOverCDPOptions { Headers = headers })
                : await pw.Chromium.ConnectAsync((string)body["wsUrl"]!, new BrowserTypeConnectOptions { Headers = headers });
            var context = browser.Contexts[0]; // the profile: a NewContextAsync() would not be saved
            var page = context.Pages.Count > 0 ? context.Pages[0] : await context.NewPageAsync();
            return ((string)body["sessionId"]!, browser, page);
        }
        if (attempt == 6 || !new[] { 409, 429, 503 }.Contains((int)res.StatusCode)) throw new Exception($"launch {(int)res.StatusCode} {body["error"]}");
        await Task.Delay(1000 * int.Parse(res.Headers.TryGetValues("retry-after", out var v) ? v.First() : "5"));
    }
}

// Proxies drop a tunnel now and then: up to two retries.
async Task Go(IPage page, string url)
{
    for (var attempt = 1; ; attempt++)
    {
        try { await page.GotoAsync(url, new() { Timeout = 60000 }); return; }
        catch (PlaywrightException) when (attempt < 3) { await Task.Delay(2000); }
    }
}
async Task Write(IPage page, string tag) { await Go(page, Site); await page.EvaluateAsync(WriteJs, tag); }
async Task<JsonNode?> Read(IPage page)
{
    await Go(page, Site);
    var found = JsonNode.Parse((await page.EvaluateAsync<JsonElement>(ReadJs)).GetRawText())!.AsObject();
    found.Remove("$id"); // Playwright .NET's reference marker, not page data
    return found;
}

var output = new JsonObject { ["profile_name_prefix"] = "case94-", ["engine"] = "chrome" };
var rows = new JsonArray();
using var playwright = await Playwright.CreateAsync();
try
{
    // Baseline: version 1 with tag "base", ended cleanly.
    var s0 = await Launch(playwright);
    await Write(s0.Page, "base");
    await s0.Browser.CloseAsync();
    output["baseline"] = await WaitForVersion(1, Stopwatch.StartNew());

    var expected = "base";
    foreach (var e in ends)
    {
        var s = await Launch(playwright, e.Cdp, e.Idle);
        var row = new JsonObject { ["end"] = e.End, ["how"] = e.How, ["found_at_start"] = await Read(s.Page), ["expected_at_start"] = expected };
        await Write(s.Page, e.End);
        var before = (int?)(await ProfileInfo())?["version"] ?? 0;
        var t = Stopwatch.StartNew();
        switch (e.End)
        {
            case "close": await s.Browser.CloseAsync(); break;
            case "idle": break; // nothing more: the session ends itself 20 s after the last activity
            case "kill": row["kill_status"] = (await Api(HttpMethod.Delete, $"/v1/me/threads/{s.Id}")).Status; break;
            default:
                await Task.Delay(e.CrashAfter * 1000);
                var cdpSession = await s.Browser.NewBrowserCDPSessionAsync();
                try { await cdpSession.SendAsync("Browser.crash"); } catch (PlaywrightException) { } // the browser dies before it can answer
                break;
        }
        row["saved"] = await WaitForVersion(before + 1, t);
        row["end_reason"] = await EndReason(s.Id);
        try { await s.Browser.CloseAsync(); } catch (PlaywrightException) { }
        rows.Add(row);
        expected = e.End;
    }
    // What each end left is what the next launch found; the last end's is read by one more launch.
    for (var i = 0; i + 1 < rows.Count; i++) rows[i]!["came_back"] = rows[i + 1]!["found_at_start"]!.DeepClone();
    var last = await Launch(playwright);
    rows[^1]!["came_back"] = await Read(last.Page);
    await last.Browser.CloseAsync();
}
finally
{
    output["ends"] = rows;
    output["node_crash"] = "not reproduced";
    for (var i = 0; i < 60 && (bool?)(await ProfileInfo())?["in_use"] == true; i++) await Task.Delay(2000);
    var del = await Api(HttpMethod.Delete, $"/v1/me/profiles/{name}");
    output["deleted"] = del.Status == 200 && await ProfileInfo() is null;
}
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
