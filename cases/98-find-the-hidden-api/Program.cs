// dotnet add package Microsoft.Playwright --version 1.60.0
// env: CDPFLEET_API_KEY
// Four public pages, one after another: the Find the hidden API tool says which response holds a value; then the page
// is rendered in a cloud Chrome (time and bytes until that data arrived), and the public endpoint meant for the data
// is called directly with plain HTTP (time and bytes of one compressed answer).
using System.Diagnostics;
using System.IO.Compression;
using System.Net.Http.Json;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Web;
using Microsoft.Playwright;

const string UA = "cdpfleet-cases/1.0 (https://cdpfleet.com/docs/cases)"; // Wikimedia asks API clients to say who they are

JsonNode? Titles(JsonNode j) => new JsonArray(j["hits"]!.AsArray().Select(h => (JsonNode?)JsonValue.Create(h!["title"]!.GetValue<string>())).ToArray());

var targets = new Target[]
{
    new("infinite-scroll sandbox", "https://quotes.toscrape.com/scroll", "Einstein",
        new Regex(@"quotes\.toscrape\.com/api/quotes\?page=1"), new Regex(@"\.author\.name$"),
        _ => "https://quotes.toscrape.com/api/quotes?page=1", j => j["quotes"]![0]!["author"]!["name"]!.DeepClone(), null, false),
    // The page asks Algolia with a search key it ships; Hacker News Search publishes its own API for this.
    new("site search", "https://hn.algolia.com/?q=playwright", "playwright",
        new Regex(@"algolia(net)?\.(com|net)/1/indexes/[^/]+/query"), new Regex(@"^\$\.hits\[0\]\.title$"),
        _ => "https://hn.algolia.com/api/v1/search?query=playwright", j => j["hits"]![0]!["title"]!.DeepClone(), Titles, false),
    new("stats dashboard", "https://pageviews.wmcloud.org/?project=en.wikipedia.org&pages=Web_scraping&range=latest-30", "Web scraping",
        new Regex(@"pageviews\.wmcloud\.org/api/metrics/pageviews/"), new Regex(@"^\$\.pages\[0\]\.title$"),
        // The same days from the Wikimedia REST API, which is documented for direct use.
        seen =>
        {
            var q = HttpUtility.ParseQueryString(new Uri(seen!).Query);
            return "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/Web_scraping/daily/"
                + q["start"]!.Replace("-", "") + "/" + q["end"]!.Replace("-", "");
        },
        j => j["pages"] is JsonArray p ? p[0]!["total"]!.DeepClone() : JsonValue.Create(j["items"]!.AsArray().Sum(i => i!["views"]!.GetValue<long>())),
        null, true),
    new("encyclopedia article", "https://en.wikipedia.org/wiki/Web_scraping", "Web scraping", null, null,
        _ => "https://en.wikipedia.org/api/rest_v1/page/summary/Web_scraping", j => j["title"]!.DeepClone(), null, false),
};

var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
using var api = new HttpClient { Timeout = TimeSpan.FromSeconds(90) };
api.DefaultRequestHeaders.Add("x-api-key", key);
// A plain HttpClient doesn't decompress, so the bytes it reads are the bytes that came over the network.
using var plain = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };

var res = await api.PostAsJsonAsync("https://starter.cdpfleet.com/chrome/session", new { headless = "new" });
if (!res.IsSuccessStatusCode) throw new Exception($"launch: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync()}");
var wsUrl = (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("wsUrl").GetString()!;

using var playwright = await Playwright.CreateAsync();
var browser = await playwright.Chromium.ConnectAsync(wsUrl, new() { Headers = new Dictionary<string, string> { ["x-api-key"] = key } });

// One Toolbox run: POST /v1/tools/hidden-api, waiting up to 55 s for the answer.
async Task<JsonObject> FindHiddenApi(Target t)
{
    var sw = Stopwatch.StartNew();
    // 4 s after the load: search boxes ask late
    var r0 = await api.PostAsJsonAsync("https://cdpfleet.com/v1/tools/hidden-api", new { url = t.Url, find = t.Find, wait_for = 4000 });
    var text = await r0.Content.ReadAsStringAsync();
    if (!r0.IsSuccessStatusCode) throw new Exception($"hidden-api {(int)r0.StatusCode} {text}");
    var run = JsonNode.Parse(text)!;
    var r = run["result"] as JsonObject;
    if (r == null || r["error"] != null || r["requests"] == null) throw new Exception($"hidden-api run {run["run_id"]}: {r?.ToJsonString()}");
    var found = r["found"] as JsonArray ?? new JsonArray();
    // Where the value is: the path we read below if the tool lists it (a value can be in several fields).
    JsonNode? hit = null;
    if (t.Endpoint != null)
    {
        foreach (var f in found)
        {
            if ((string?)f!["source"] != "request" || !t.Endpoint.IsMatch((string)f["url"]!)) continue;
            hit ??= f;
            if (t.Path!.IsMatch((string)f["path"]!)) { hit = f; break; }
        }
    }
    var out_ = new JsonObject
    {
        ["ms"] = sw.ElapsedMilliseconds, ["status"] = r["http_status"]?.DeepClone(), ["json_requests"] = r["json_requests"]?.DeepClone(),
        ["embedded"] = r["embedded"]!.AsArray().Count, ["found"] = found.Count,
        ["endpoint"] = null, ["endpoint_url"] = null, ["path"] = null, ["endpoint_bytes"] = null, ["page_value"] = null, ["page_values"] = null,
    };
    if (hit != null)
    {
        var u = (string)hit["url"]!;
        out_["endpoint"] = u.Split('?', 2)[0];
        out_["endpoint_url"] = u;
        out_["path"] = hit["path"]!.DeepClone();
        var req = r["requests"]!.AsArray().FirstOrDefault(q => (string?)q!["url"] == u);
        if (req != null)
        {
            out_["endpoint_bytes"] = req["bytes"]!.DeepClone();
            out_["page_value"] = t.Value(req["json"]!);
            if (t.Values != null) out_["page_values"] = t.Values(req["json"]!);
        }
    }
    return out_;
}

// The page in a fresh context: time until the data response finished (the HTML for the article) and the load event,
// and the response bodies downloaded until both happened, as sent over the network (compressed).
async Task<JsonObject> Render(Target t)
{
    var context = await browser.NewContextAsync();
    var tab = await context.NewPageAsync();
    var gate = new object();
    long bodies = 0, requests = 0, dataMs = -1;
    var data = new TaskCompletionSource();
    var pending = new List<Task>();
    var sw = Stopwatch.StartNew();
    async Task Count(IRequest req, long at)
    {
        bool isData = t.Endpoint != null ? t.Endpoint.IsMatch(req.Url) : req.ResourceType == "document";
        lock (gate) if (isData && dataMs < 0) { dataMs = at; data.TrySetResult(); }
        try
        {
            var s = await req.SizesAsync();
            lock (gate) { bodies += s.ResponseBodySize; requests++; }
        }
        catch (PlaywrightException) { /* gone already */ }
    }
    tab.RequestFinished += (_, req) => { lock (gate) pending.Add(Count(req, sw.ElapsedMilliseconds)); };
    await tab.GotoAsync(t.Url, new() { WaitUntil = WaitUntilState.Load, Timeout = 45000 });
    var loadMs = sw.ElapsedMilliseconds;
    await Task.WhenAny(data.Task, Task.Delay(20000));
    var doneMs = sw.ElapsedMilliseconds;
    await Task.Delay(500); // let the last sizes() calls land
    Task[] waiting;
    lock (gate) waiting = pending.ToArray();
    await Task.WhenAll(waiting);
    await context.CloseAsync();
    return new JsonObject
    {
        ["load_ms"] = loadMs, ["data_ms"] = dataMs < 0 ? null : dataMs, ["done_ms"] = doneMs, ["requests"] = requests, ["body_bytes"] = bodies,
    };
}

// Plain HTTPS GET, gzip asked for.
async Task<(int Status, long Ms, int Bytes, string Encoding, string Body)> Get(string url)
{
    var sw = Stopwatch.StartNew();
    using var req = new HttpRequestMessage(HttpMethod.Get, url);
    req.Headers.TryAddWithoutValidation("user-agent", UA);
    req.Headers.TryAddWithoutValidation("accept-encoding", "gzip");
    req.Headers.TryAddWithoutValidation("accept", "application/json");
    using var r = await plain.SendAsync(req);
    var raw = await r.Content.ReadAsByteArrayAsync();
    var ms = sw.ElapsedMilliseconds;
    var enc = r.Content.Headers.ContentEncoding.FirstOrDefault() ?? "none";
    byte[] body = raw;
    if (enc == "gzip")
    {
        using var z = new GZipStream(new MemoryStream(raw), CompressionMode.Decompress);
        using var m = new MemoryStream();
        await z.CopyToAsync(m);
        body = m.ToArray();
    }
    return ((int)r.StatusCode, ms, raw.Length, enc, Encoding.UTF8.GetString(body));
}

try
{
    var list = new JsonArray();
    foreach (var t in targets)
    {
        var tool = await FindHiddenApi(t);
        var rendered = await Render(t);
        var seen = (string?)tool["endpoint_url"];
        var directUrl = t.Direct(seen);
        var d = await Get(directUrl);
        var j = JsonNode.Parse(d.Body)!;
        var out_ = new JsonObject
        {
            ["kind"] = t.Kind, ["url"] = t.Url, ["find"] = t.Find, ["tool"] = tool, ["rendered"] = rendered,
            ["direct"] = new JsonObject
            {
                ["url"] = directUrl, ["status"] = d.Status, ["ms"] = d.Ms, ["bytes"] = d.Bytes, ["encoding"] = d.Encoding,
                ["value"] = t.Value(j), ["values"] = t.Values?.Invoke(j),
            },
        };
        if (t.Own)
        {
            var o = await Get(seen!);
            string? error = null;
            try { error = (string?)JsonNode.Parse(o.Body)?["error"]?["code"]; } catch (JsonException) { /* not JSON */ }
            out_["own_endpoint"] = new JsonObject { ["status"] = o.Status, ["error"] = error };
        }
        else
        {
            // Published without the endpoint's query (Hacker News Search's carries the site's search key), except the
            // dashboard's, which the direct call is built from.
            tool.Remove("endpoint_url");
        }
        list.Add(out_);
    }
    var result = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-dd"), ["browser"] = $"chrome {browser.Version}", ["pages"] = list };
    Console.WriteLine(result.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
}
finally
{
    await browser.CloseAsync();
}

// endpoint null: the article arrives as HTML. Own: also try the page's own endpoint without the page.
record Target(string Kind, string Url, string Find, Regex? Endpoint, Regex? Path, Func<string?, string> Direct,
    Func<JsonNode, JsonNode?> Value, Func<JsonNode, JsonNode?>? Values, bool Own);
