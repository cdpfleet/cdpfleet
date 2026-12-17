// dotnet add package Microsoft.Playwright --version 1.60.0
// env: CDPFLEET_API_KEY
// Five public pages, one after another in one browser: each loaded with everything, again with everything (how much a
// page changes by itself), then once per category blocked — the categories and rules of the What can be blocked tool.
using System.Net.Http.Json;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Playwright;

(string Kind, string Url)[] pages =
{
    ("news front page", "https://www.theguardian.com/international"),
    ("docs page", "https://developer.mozilla.org/en-US/docs/Web/HTML"),
    ("Wikipedia article", "https://en.wikipedia.org/wiki/Web_scraping"),
    ("shop category page", "https://www.ikea.com/us/en/cat/chairs-fu002/"),
    ("scraping sandbox", "https://books.toscrape.com/"),
};
// The tool's "trackers" hosts (analytics, ads, tag managers); a host matches itself and its subdomains.
string[] trackers = { "google-analytics.com", "analytics.google.com", "googletagmanager.com", "doubleclick.net", "googlesyndication.com",
    "googleadservices.com", "adservice.google.com", "facebook.net", "connect.facebook.net", "hotjar.com", "clarity.ms", "segment.io",
    "segment.com", "mixpanel.com", "amplitude.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "adnxs.com",
    "amazon-adsystem.com", "scorecardresearch.com", "quantserve.com", "bat.bing.com", "ads-twitter.com", "ads.linkedin.com",
    "snap.licdn.com", "analytics.tiktok.com", "ct.pinterest.com", "tealiumiq.com", "adobedtm.com", "newrelic.com", "nr-data.net",
    "fullstory.com", "mouseflow.com", "chartbeat.com", "heapanalytics.com", "yieldmo.com", "pubmatic.com", "rubiconproject.com",
    "openx.net", "casalemedia.com", "adsrvr.org" };
bool IsTracker(string url)
{
    if (!Uri.TryCreate(url, UriKind.Absolute, out var u)) return false;
    return trackers.Any(h => u.Host == h || u.Host.EndsWith("." + h));
}
// Which category a request belongs to; a request can be in two (a tracker's image).
var categories = new (string Name, Func<IRequest, bool> Test)[]
{
    ("images", r => r.ResourceType == "image"),
    ("fonts", r => r.ResourceType == "font"),
    ("media", r => r.ResourceType == "media"),
    ("trackers", r => IsTracker(r.Url)),
    ("stylesheets", r => r.ResourceType == "stylesheet"),
};
// The share of pixels whose colour moved by more than 48 (sum over R, G, B): the tool's measure, run in the browser.
const string Diff = """
    async ([a, b]) => {
      const pixels = async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
        g.drawImage(img, 0, 0);
        return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
      };
      const x = await pixels(a), y = await pixels(b);
      const w = Math.min(x.w, y.w), h = Math.min(x.h, y.h), total = Math.max(x.w, y.w) * Math.max(x.h, y.h);
      let changed = total - w * h;
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        const i = (r * x.w + c) * 4, j = (r * y.w + c) * 4;
        if (Math.abs(x.d[i] - y.d[j]) + Math.abs(x.d[i + 1] - y.d[j + 1]) + Math.abs(x.d[i + 2] - y.d[j + 2]) > 48) changed++;
      }
      return changed / total;
    }
    """;
string Verdict(double d) => d < 0.01 ? "same" : d < 0.05 ? "small changes" : "changes the page";

var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
using var http = new HttpClient();
http.DefaultRequestHeaders.Add("x-api-key", key);
var res = await http.PostAsJsonAsync("https://starter.cdpfleet.com/chrome/session", new { headless = "new" });
if (!res.IsSuccessStatusCode) throw new Exception($"launch: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync()}");
var wsUrl = (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("wsUrl").GetString()!;

using var playwright = await Playwright.CreateAsync();
var browser = await playwright.Chromium.ConnectAsync(wsUrl, new() { Headers = new Dictionary<string, string> { ["x-api-key"] = key } });

// One load in a fresh context (empty cache): every byte on the wire, by category, and a screenshot.
async Task<(int? Status, string Title, string Shot, int Requests, long Bytes, int Blocked, JsonObject By)> Load(string url, string? block)
{
    var context = await browser.NewContextAsync(new() { ViewportSize = new() { Width = 1366, Height = 900 } });
    // Every load goes through the same handler, so the blocked and unblocked loads differ only in what is aborted.
    await context.RouteAsync("**/*", route =>
        block != null && categories.First(c => c.Name == block).Test(route.Request) ? route.AbortAsync() : route.ContinueAsync());
    var page = await context.NewPageAsync();
    var gate = new object();
    long bytes = 0;
    int requests = 0, blocked = 0;
    var by = categories.ToDictionary(c => c.Name, _ => new long[2]);
    var pending = new List<Task>();
    async Task Count(IRequest req)
    {
        RequestSizesResult s;
        try { s = await req.SizesAsync(); } catch (PlaywrightException) { return; }
        long n = s.RequestHeadersSize + s.RequestBodySize + s.ResponseHeadersSize + s.ResponseBodySize;
        lock (gate)
        {
            requests++;
            bytes += n;
            foreach (var c in categories) if (c.Test(req)) { by[c.Name][0]++; by[c.Name][1] += n; }
        }
    }
    void Finished(object? _, IRequest req) { lock (gate) pending.Add(Count(req)); }
    page.RequestFinished += Finished;
    page.RequestFailed += (_, _) => { lock (gate) blocked++; };
    var answer = await page.GotoAsync(url, new() { WaitUntil = WaitUntilState.DOMContentLoaded, Timeout = 60000 });
    // DOM ready, then the same fixed 5 s for every load ('load' can wait forever on a blocked video).
    await page.WaitForTimeoutAsync(5000);
    var shot = Convert.ToBase64String(await page.ScreenshotAsync());
    var title = await page.TitleAsync();
    page.RequestFinished -= Finished;
    Task[] waiting;
    lock (gate) waiting = pending.ToArray();
    await Task.WhenAll(waiting);
    await context.CloseAsync();
    var byJson = new JsonObject();
    foreach (var c in categories) byJson[c.Name] = new JsonObject { ["requests"] = by[c.Name][0], ["bytes"] = by[c.Name][1] };
    return (answer?.Status, title, shot, requests, bytes, blocked, byJson);
}

try
{
    var scratch = await (await browser.NewContextAsync()).NewPageAsync(); // where the screenshots are compared
    async Task<double> Compare(string a, string b) => Math.Round(await scratch.EvaluateAsync<double>(Diff, new[] { a, b }), 4);
    var list = new JsonArray();
    foreach (var (kind, url) in pages)
    {
        var full = await Load(url, null);
        var again = await Load(url, null);
        var blockedOut = new JsonObject();
        foreach (var c in categories)
        {
            var v = await Load(url, c.Name);
            var d = await Compare(full.Shot, v.Shot);
            blockedOut[c.Name] = new JsonObject
            {
                ["requests"] = v.Requests, ["failed"] = v.Blocked, ["bytes"] = v.Bytes, ["saved_bytes"] = full.Bytes - v.Bytes,
                ["saved_ratio"] = Math.Round(1 - (double)v.Bytes / full.Bytes, 3), ["diff"] = d, ["verdict"] = Verdict(d),
            };
        }
        list.Add(new JsonObject
        {
            ["kind"] = kind, ["url"] = url, ["status"] = full.Status, ["title"] = full.Title, ["requests"] = full.Requests, ["bytes"] = full.Bytes,
            ["by_category"] = full.By, ["again"] = new JsonObject { ["bytes"] = again.Bytes, ["diff"] = await Compare(full.Shot, again.Shot) },
            ["blocked"] = blockedOut,
        });
    }
    var result = new JsonObject
    {
        ["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd"), ["browser"] = $"chrome {browser.Version}", ["viewport"] = "1366x900", ["pages"] = list,
    };
    Console.WriteLine(result.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
}
finally
{
    await browser.CloseAsync();
}
