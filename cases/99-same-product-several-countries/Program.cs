// .NET 8+, no packages needed. env: CDPFLEET_API_KEY
using System.Net.Http.Json;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

const string Api = "https://cdpfleet.com";
var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
string[] countries = ["de", "jp", "br", "in", "tr"];
(string Kind, string Tool, string Url, string? Selector)[] pagesToCheck =
[
    ("subscription plans", "price", "https://help.netflix.com/en/node/24926", "h3 + ul > li"),
    ("international retailer", "price", "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition", null),
    ("software pricing", "price", "https://www.jetbrains.com/idea/buy/", "[data-test=\"product-price\"]"),
    ("streaming plans (one country)", "access", "https://www.hulu.com/welcome", null),
];
const string LivePage = "software pricing";
const string LiveCountry = "jp"; // the result row reproduced in a live tab
var http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
http.DefaultRequestHeaders.Add("x-api-key", key);

async Task<(int Status, JsonObject Json)> Call(HttpMethod method, string path, JsonObject? body = null)
{
    using var req = new HttpRequestMessage(method, Api + path);
    if (body != null) req.Content = JsonContent.Create(body);
    using var res = await http.SendAsync(req);
    JsonObject j;
    try { j = JsonNode.Parse(await res.Content.ReadAsStringAsync()) as JsonObject ?? new JsonObject(); } catch (JsonException) { j = new JsonObject(); }
    return ((int)res.StatusCode, j);
}
string? Str(JsonNode? o, string k) => o?[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

// One country in one check, the way the tool page runs it: start it, then read it until it is done.
async Task<JsonObject> CheckOne((string Kind, string Tool, string Url, string? Selector) page, string cc)
{
    var body = new JsonObject { ["url"] = page.Url, ["countries"] = new JsonArray(cc), ["max_wait"] = 60, ["wait"] = 50 };
    if (page.Selector != null) body["selector"] = page.Selector;
    var (status, j) = await Call(HttpMethod.Post, $"/v1/tools/{page.Tool}-check", body);
    if (status != 200 && status != 202)
        return new JsonObject { ["country"] = cc, ["state"] = "done", ["error"] = Str(j, "error") ?? $"http_{status}", ["message"] = Str(j, "message") };
    while (Str(j, "status") == "running") (_, j) = await Call(HttpMethod.Get, $"/v1/tools/checks/{Str(j, "check_id")}?wait=50");
    var row = (JsonObject)j["results"]![cc]!.DeepClone();
    row.Remove("call_id"); // ids of our own calls, not part of what the country saw
    row.Remove("screenshot_url"); // a link that needs no key: never publish it
    return row;
}

var pages = new JsonArray();
JsonObject? source = null;
var sourcePage = pagesToCheck.First(p => p.Kind == LivePage);
foreach (var page in pagesToCheck) // one page, one country at a time: one browser on each site at any moment
{
    var results = new JsonObject();
    foreach (var cc in countries)
    {
        var row = await CheckOne(page, cc);
        // A country's exit can be down for a minute (country_unavailable): wait and try again. A timeout is retried at once.
        for (var retry = 0; retry < 2 && Str(row, "error") != null && row["http_status"] == null; retry++)
        {
            if (Str(row, "error") == "country_unavailable") await Task.Delay(30000);
            row = await CheckOne(page, cc);
        }
        results[cc] = row;
    }
    var p = new JsonObject { ["kind"] = page.Kind, ["tool"] = page.Tool, ["url"] = page.Url, ["selector"] = page.Selector, ["results"] = results };
    pages.Add(p);
    if (page.Kind == LivePage) source = p;
}

// The "Live tab" button under one result row: a remote tab on that row's final URL, in that country.
var liveRow = source!["results"]![LiveCountry]!;
var live = new JsonObject
{
    ["page"] = LivePage, ["country"] = LiveCountry, ["row_price"] = liveRow["price"]?.DeepClone(), ["row_final_url"] = Str(liveRow, "final_url"),
};
var (openStatus, opened) = await Call(HttpMethod.Post, "/v1/functions/livetab",
    new JsonObject { ["url"] = Str(liveRow, "final_url") ?? sourcePage.Url, ["country"] = LiveCountry, ["max_duration"] = 180, ["idle_timeout"] = 120 });
live["open_status"] = openStatus;
live["live_url_host"] = Str(opened, "live_url") is string lu ? new Uri(lu).Host : null; // the link itself controls the tab: not printed
if (Str(opened, "livetab_id") is string id)
{
    var tab = new JsonObject();
    for (var i = 0; i < 20; i++)
    {
        (_, tab) = await Call(HttpMethod.Get, $"/v1/functions/livetab/{id}");
        if (!string.IsNullOrEmpty(Str(tab, "title")) && Str(tab, "url") is string u && u != "about:blank") break;
        await Task.Delay(3000);
    }
    live["tab"] = new JsonObject { ["status"] = Str(tab, "status"), ["url"] = Str(tab, "url"), ["title"] = Str(tab, "title") };
    live["close_status"] = (await Call(HttpMethod.Delete, $"/v1/functions/livetab/{id}")).Status;
}
// The row's "Code" button: the same page in the same country as one scrape call, reading the same selector.
var (codeStatus, code) = await Call(HttpMethod.Post, "/v1/functions/scrape", new JsonObject
{
    ["url"] = sourcePage.Url, ["country"] = LiveCountry, ["formats"] = new JsonArray("screenshot"),
    ["extract"] = new JsonObject { ["title"] = "title", ["price"] = sourcePage.Selector }, ["max_wait"] = 60,
});
live["code"] = new JsonObject
{
    ["status"] = codeStatus, ["http_status"] = code["status"]?.DeepClone(), ["final_url"] = Str(code, "url"),
    ["price_text"] = code["extract"]?["price"]?.DeepClone(), ["title"] = code["extract"]?["title"]?.DeepClone(),
};

var output = new JsonObject
{
    ["measured_at"] = DateTime.Now.ToString("yyyy-MM-dd"), ["countries"] = new JsonArray(countries.Select(c => (JsonNode)c).ToArray()),
    ["pages"] = pages, ["live"] = live,
};
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
