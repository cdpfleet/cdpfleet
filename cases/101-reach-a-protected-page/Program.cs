// dotnet add package Microsoft.Playwright --version 1.60.0. env: CDPFLEET_DEDICATED_API_KEY (Reach a protected page comes with paid plans)
// A marketplace search behind a bot check, three ways, one after another:
//   1. plain: a headless Chrome of ours opens it straight away;
//   2. Reach a protected page: the tool tries its browser setups one by one, each on a fresh residential IP, until
//      one gets through, and hands back how (browser, launch options, proxy token, cookies, browser identity);
//   3. reuse: your own Playwright session started with what it handed back opens the page again.
using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Playwright;

var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
const string Api = "https://cdpfleet.com";
const string Url = "https://www.etsy.com/search?q=desk%20lamp";
var clock = Stopwatch.StartNew();
using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(180) };
http.DefaultRequestHeaders.Add("x-api-key", key);

async Task<JsonObject> Call(HttpMethod method, string url, JsonNode? body = null)
{
    var req = new HttpRequestMessage(method, url);
    if (body != null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
    var r = await http.SendAsync(req);
    var text = await r.Content.ReadAsStringAsync();
    if ((int)r.StatusCode >= 400) throw new Exception($"{method} {url}: {(int)r.StatusCode} {text}");
    return JsonNode.Parse(text)!.AsObject();
}
using var pw = await Playwright.CreateAsync();
async Task<IBrowser> Session(string engine, JsonNode launch)
{
    var ws = (string)(await Call(HttpMethod.Post, $"https://starter.cdpfleet.com/{engine}/session", launch))["wsUrl"]!;
    var family = engine is "camoufox" or "firefox" ? pw.Firefox : pw.Chromium;
    return await family.ConnectAsync(ws, new() { Headers = new Dictionary<string, string> { ["x-api-key"] = key } });
}
// The page's response, or null and the error's first line.
async Task<(IResponse?, string?)> Go(IPage page, string url)
{
    IResponse? res = null;
    string? error = null;
    try { res = await page.GotoAsync(url, new() { WaitUntil = WaitUntilState.DOMContentLoaded, Timeout = 60000 }); }
    catch (PlaywrightException e) { var m = e.Message.Split('\n')[0]; error = m[..Math.Min(160, m.Length)]; }
    await page.WaitForTimeoutAsync(5000);
    return (res, error);
}
// Reached = an answer below 400 with more than 1,500 characters of text (the tool's own rule).
async Task<JsonObject> Look(IPage page, IResponse? res, Stopwatch started)
{
    var text = "";
    try { text = await page.Locator("body").InnerTextAsync(); } catch (PlaywrightException) { }
    return new JsonObject
    {
        ["http_status"] = res?.Status, ["title"] = await page.TitleAsync(), ["text_chars"] = text.Length,
        ["mentions_query"] = text.Contains("desk lamp", StringComparison.OrdinalIgnoreCase), ["seconds"] = Math.Round(started.Elapsed.TotalSeconds, 1),
    };
}

var outp = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"), ["language"] = "csharp", ["url"] = Url };

// 1. Plain: headless Chrome on the plan's own exit, straight to the page.
var sw = Stopwatch.StartNew();
var plain = await Session("chrome", new JsonObject { ["headless"] = "new" });
try
{
    var page = await (await plain.NewContextAsync()).NewPageAsync();
    outp["plain"] = await Look(page, (await Go(page, Url)).Item1, sw);
}
finally { await plain.CloseAsync(); }

// 2. Reach a protected page. A run takes minutes: the first answer is usually 202, then poll the run.
var run = await Call(HttpMethod.Post, $"{Api}/v1/tools/reach-page", new JsonObject { ["url"] = Url, ["country"] = "us", ["max_attempts"] = 6, ["expect"] = new JsonObject { ["text"] = "desk lamp" } });
while ((string?)run["status"] is "running" or "queued")
    run = await Call(HttpMethod.Get, $"{Api}/v1/tools/runs/{(string)run["run_id"]!}?wait=50");
var r = run["result"] as JsonObject ?? new JsonObject();
var reuse = r["reuse"] as JsonObject;
var ok = (bool?)r["ok"] ?? false;
var attempts = new JsonArray();
foreach (var a in r["attempts"]?.AsArray() ?? new JsonArray())
    attempts.Add(new JsonObject
    {
        ["recipe"] = a!["recipe"]?.DeepClone(), ["outcome"] = a["outcome"]?.DeepClone(), ["where"] = a["where"]?.DeepClone(),
        ["http_status"] = a["http_status"]?.DeepClone(), ["block"] = a["block"]?["vendor"]?.DeepClone(), ["seconds"] = a["seconds"]?.DeepClone(),
    });
outp["reach"] = new JsonObject
{
    ["ok"] = ok, ["learned"] = r["learned"]?.DeepClone(), ["tried_first"] = r["order"]?.AsArray().FirstOrDefault()?.DeepClone(), ["attempts"] = attempts,
    ["winner"] = r["strategy_used"]?["recipe"]?.DeepClone(), ["engine"] = reuse?["browser"]?.DeepClone(), ["seconds"] = r["seconds"]?.DeepClone(),
    ["resi_mb"] = r["resi_mb"]?.DeepClone(), ["cookies"] = r["cookies"]?["cookies"]?.AsArray().Count ?? 0,
    ["has_ua_override"] = reuse?["user_agent_override"] != null, ["expires_at"] = reuse?["expires_at"]?.DeepClone(),
};

// 3. Reuse: the same browser, launch options and sticky residential IP (the proxy token), the run's cookies,
//    and, for Chromium setups, its context options and browser identity. Valid while that IP lives.
//    The sticky exit can fail a connection now and then (a TLS or tunnel error page): then try once more on the same IP.
if (ok && reuse != null)
{
    var engine = (string)reuse["browser"]!;
    var failed = new JsonArray();
    outp["reuse_failed"] = failed;
    for (var n = 1; n <= 2; n++)
    {
        sw = Stopwatch.StartNew();
        var own = await Session(engine, reuse["launch"]!.DeepClone());
        JsonObject seen;
        try
        {
            // Chromium setups hand back their context options (locale, timezone, screen); Camoufox makes its own from the IP.
            var c = reuse["context"] as JsonObject ?? new JsonObject();
            var opts = new BrowserNewContextOptions { StorageState = r["cookies"]!.ToJsonString() };
            if (c["locale"] != null) opts.Locale = (string)c["locale"]!;
            if (c["timezoneId"] != null) opts.TimezoneId = (string)c["timezoneId"]!;
            if (c["userAgent"] != null) opts.UserAgent = (string)c["userAgent"]!;
            if (c["viewport"] is JsonObject v) opts.ViewportSize = new() { Width = (int)v["width"]!, Height = (int)v["height"]! };
            if (c["screen"] is JsonObject sc) opts.ScreenSize = new() { Width = (int)sc["width"]!, Height = (int)sc["height"]! };
            if (c["deviceScaleFactor"] != null) opts.DeviceScaleFactor = (float)c["deviceScaleFactor"]!;
            if (c["isMobile"] != null) opts.IsMobile = (bool)c["isMobile"]!;
            if (c["hasTouch"] != null) opts.HasTouch = (bool)c["hasTouch"]!;
            var context = await own.NewContextAsync(opts);
            var page = await context.NewPageAsync();
            if (reuse["user_agent_override"] is JsonObject ua)
                await (await context.NewCDPSessionAsync(page)).SendAsync("Emulation.setUserAgentOverride", JsonSerializer.Deserialize<Dictionary<string, object>>(ua.ToJsonString()));
            var (res, error) = await Go(page, (string)r["final_url"]!);
            seen = await Look(page, res, sw);
            seen["browser"] = engine;
            seen["try"] = n;
            seen["error"] = error;
        }
        finally { await own.CloseAsync(); }
        if (((int?)seen["http_status"] == 200 && (int)seen["text_chars"]! > 1500) || n == 2) { outp["reuse"] = seen; break; }
        failed.Add(seen);
    }
}
outp["total_s"] = Math.Round(clock.Elapsed.TotalSeconds);
Console.WriteLine(outp.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
