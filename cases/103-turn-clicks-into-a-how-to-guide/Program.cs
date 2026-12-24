// .NET 8 (no packages). env: CDPFLEET_API_KEY
// Three how-to guides from one API call each (POST /v1/tools/guide): a browser on the fleet does the steps, takes a
// picture a step with the place framed, and answers with the guide as one HTML file and a PowerPoint. The second guide
// names a link by its text where the page has several with that text; the third gives a selector instead.
using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
var guidesIn = JsonNode.Parse("""
[
  {"url": "https://en.wikipedia.org/wiki/Web_browser", "name": "Save a Wikipedia article as a PDF", "steps": [
    {"action": "click", "selector": "#vector-page-tools-dropdown-checkbox", "say": "Open the Tools menu"},
    {"action": "click", "text": "Download as PDF"},
    {"action": "wait", "value": 1500}]},
  {"url": "https://www.python.org/", "name": "Get Python for Windows", "steps": [
    {"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
    {"action": "click", "text": "Windows"}]},
  {"url": "https://www.python.org/", "name": "Get Python for Windows", "steps": [
    {"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
    {"action": "click", "selector": "p a[href=\"/downloads/windows/\"]", "say": "Under \"Looking for Python with a different OS?\", click Windows"},
    {"action": "wait", "value": 1000}]}
]
""")!.AsArray();

async Task<byte[]> Fetch(string url)
{
    var r = await http.GetAsync(url);
    if (!r.IsSuccessStatusCode) throw new Exception($"GET {url} {(int)r.StatusCode}");
    return await r.Content.ReadAsByteArrayAsync();
}

var guides = new JsonArray();
foreach (var g in guidesIn)
{
    var clock = Stopwatch.StartNew();
    var req = new HttpRequestMessage(HttpMethod.Post, "https://cdpfleet.com/v1/tools/guide") { Content = new StringContent(g!.ToJsonString(), Encoding.UTF8, "application/json") };
    req.Headers.Add("x-api-key", key);
    var res = await http.SendAsync(req);
    var text = await res.Content.ReadAsStringAsync();
    if ((int)res.StatusCode != 200 && (int)res.StatusCode != 202) throw new Exception($"guide {(int)res.StatusCode} {text}");
    var run = JsonNode.Parse(text)!.AsObject();
    // A guide that takes longer than 55 s answers 202 "running": ask its run until it's done.
    while (run["status"]?.GetValue<string>() == "running")
    {
        var q = new HttpRequestMessage(HttpMethod.Get, run["status_url"]!.GetValue<string>() + "?wait=55");
        q.Headers.Add("x-api-key", key);
        run = JsonNode.Parse(await (await http.SendAsync(q)).Content.ReadAsStringAsync())!.AsObject();
    }
    var seconds = Math.Round(clock.Elapsed.TotalSeconds, 1);
    var r = run["result"]?.AsObject() ?? new JsonObject();
    var files = r["files"]?.AsObject() ?? new JsonObject();
    JsonNode? failed = null;
    if (r["failed"] is JsonObject f) failed = new JsonObject { ["step"] = f["step"]?.DeepClone(), ["error"] = f["error"]?.DeepClone(), ["message"] = f["message"]?.DeepClone() };
    else if (r["error"] != null) failed = new JsonObject { ["step"] = null, ["error"] = r["error"]!.DeepClone(), ["message"] = r["message"]?.DeepClone() };
    var steps = new JsonArray();
    foreach (var s in r["steps"]?.AsArray() ?? new JsonArray())
        steps.Add(new JsonObject
        {
            ["n"] = s!["n"]!.DeepClone(), ["action"] = s["action"]!.DeepClone(), ["text"] = s["text"]!.DeepClone(),
            ["framed"] = s["box"] != null, ["url"] = s["url"]!.DeepClone(),
            ["picture_bytes"] = files[s["picture"]!.GetValue<string>()]?["bytes"]?.DeepClone(),
        });
    var output = new JsonObject
    {
        ["name"] = g["name"]!.DeepClone(), ["url"] = g["url"]!.DeepClone(), ["status"] = run["status"]?.DeepClone(),
        ["seconds"] = seconds, ["ok"] = r["ok"]?.GetValue<bool>() == true, ["failed"] = failed, ["steps"] = steps, ["html"] = null, ["slides"] = null,
    };
    // The guide as one HTML file: every picture inside it, nothing loaded from elsewhere.
    if (files["guide"] is JsonObject gf)
    {
        var raw = await Fetch(gf["url"]!.GetValue<string>());
        var html = Encoding.UTF8.GetString(raw);
        output["html"] = new JsonObject
        {
            ["bytes"] = raw.Length,
            ["pictures"] = Regex.Matches(html, @"<img\b").Count,
            ["inline_pictures"] = Regex.Matches(html, "src=\"data:image/").Count,
            ["outside_loads"] = Regex.Matches(html, "src=\"https?://").Count,
        };
    }
    // The PowerPoint: a zip with one ppt/slides/slideN.xml per slide.
    if (files["guide-slides"] is JsonObject sf)
    {
        var pptx = await Fetch(sf["url"]!.GetValue<string>());
        var names = Regex.Matches(Encoding.Latin1.GetString(pptx), @"ppt/slides/slide\d+\.xml").Select(m => m.Value).ToHashSet();
        output["slides"] = new JsonObject { ["bytes"] = pptx.Length, ["zip"] = pptx.Length > 1 && pptx[0] == 'P' && pptx[1] == 'K', ["slides"] = names.Count };
    }
    guides.Add(output);
}
var doc = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("o"), ["language"] = "csharp", ["guides"] = guides };
Console.WriteLine(doc.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
