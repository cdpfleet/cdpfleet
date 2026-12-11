// dotnet add package Microsoft.Playwright --version 1.60.0. env: CDPFLEET_DEDICATED_API_KEY
// The three snippets a newcomer copies in their first hour, as published, timed:
//   1. /docs/start "From code": launch a browser, connect, open a page, print its title, close.
//   2. /docs/functions/screenshot: a full-page screenshot through the Functions API.
//   3. /docs/functions/scrape: a page as Markdown + links, with two CSS selectors extracted to JSON.
// The only change from the published code: the key comes from CDPFLEET_DEDICATED_API_KEY (our measuring
// account) instead of CDPFLEET_API_KEY, and each call is timed.
using System.Diagnostics;
using System.Net.Http.Json;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Playwright;

var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
var t = new JsonObject();
var outp = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"), ["language"] = "csharp" };
long Ms(Stopwatch sw) => sw.ElapsedMilliseconds;

// 1. /docs/start — launch, connect, open, title, close
var sw = Stopwatch.StartNew();
using var http = new HttpClient();
http.DefaultRequestHeaders.Add("x-api-key", key);
var body = """
    {
      "headless": "new"
    }
    """;
var res = await http.PostAsync("https://starter.cdpfleet.com/chromium/session",
    new StringContent(body, Encoding.UTF8, "application/json"));
if (!res.IsSuccessStatusCode)
    throw new Exception($"launch failed: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync()}");
var wsUrl = (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("wsUrl").GetString()!;
long launch = Ms(sw);

using var playwright = await Playwright.CreateAsync();
sw.Restart();
var browser = await playwright.Chromium.ConnectAsync(wsUrl, new BrowserTypeConnectOptions
{
    Headers = new Dictionary<string, string> { ["x-api-key"] = key },
});
long connect = Ms(sw);
sw.Restart();
var page = await browser.NewPageAsync();
await page.GotoAsync("https://example.com");
long gotoMs = Ms(sw);
outp["title"] = await page.TitleAsync();
sw.Restart();
await browser.CloseAsync(); // ends the session and stops billing
long close = Ms(sw);
long firstPage = launch + connect + gotoMs + close;
t["launch_ms"] = launch; t["connect_ms"] = connect; t["goto_ms"] = gotoMs; t["close_ms"] = close; t["first_page_ms"] = firstPage;

// 2. /docs/functions/screenshot
using var fn = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
fn.DefaultRequestHeaders.Add("x-api-key", key);
sw.Restart();
var shot = await fn.PostAsJsonAsync("https://cdpfleet.com/v1/functions/screenshot", new
{
    url = "https://example.com/",
    country = "de",
    full_page = true,
});
if (!shot.IsSuccessStatusCode) throw new Exception($"{(int)shot.StatusCode} {await shot.Content.ReadAsStringAsync()}");
var png = await shot.Content.ReadAsByteArrayAsync();
long shotMs = Ms(sw);
t["screenshot_ms"] = shotMs;
outp["screenshot"] = new JsonObject
{
    ["status"] = (int)shot.StatusCode,
    ["content_type"] = shot.Content.Headers.ContentType?.ToString(),
    ["bytes"] = png.Length,
    ["png"] = png.Length > 4 && Encoding.ASCII.GetString(png, 1, 3) == "PNG",
};

// 3. /docs/functions/scrape
sw.Restart();
var scrape = await fn.PostAsJsonAsync("https://cdpfleet.com/v1/functions/scrape", new
{
    url = "https://books.toscrape.com/",
    formats = new[] { "markdown", "links" },
    extract = new Dictionary<string, object>
    {
        ["title"] = "h1",
        ["prices"] = new { selector = ".price_color", all = true },
    },
});
if (!scrape.IsSuccessStatusCode) throw new Exception($"{(int)scrape.StatusCode} {await scrape.Content.ReadAsStringAsync()}");
var data = JsonNode.Parse(await scrape.Content.ReadAsStringAsync())!.AsObject();
long scrapeMs = Ms(sw);
t["scrape_ms"] = scrapeMs;
var extract = data["extract"]?.AsObject();
var prices = extract?["prices"]?.AsArray();
outp["scrape"] = new JsonObject
{
    ["status"] = (int)scrape.StatusCode,
    ["title"] = extract?["title"]?.GetValue<string>(),
    ["prices"] = prices?.Count ?? 0,
    ["first_price"] = prices is { Count: > 0 } ? prices[0]!.GetValue<string>() : null,
    ["markdown_chars"] = data["markdown"]?.GetValue<string>().Length ?? 0,
    ["links"] = data["links"]?.AsArray().Count ?? 0,
};

t["total_ms"] = firstPage + shotMs + scrapeMs;
outp["timings"] = t;
Console.WriteLine(outp.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
