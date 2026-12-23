// .NET 8 (no packages). env: CDPFLEET_DEDICATED_API_KEY (Best coverage comes with dedicated plans of 2+ threads)
// The same marketplace search watched by two monitors, one after the other:
//   1. a plain monitor: each check reads the page with a plain browser of the Functions service;
//   2. a monitor with Best coverage ("browser": "best"): each check reaches the page through real browser setups on
//      residential IPs first, and says in last_coverage which setup got through, on which attempt.
// A new monitor checks right away; the program waits for that first check, prints it, and deletes the monitor.
using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
const string Api = "https://cdpfleet.com";
const string Url = "https://www.etsy.com/search?q=desk%20lamp";
var clock = Stopwatch.StartNew();
using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
http.DefaultRequestHeaders.Add("x-api-key", key);

async Task<JsonObject> Call(HttpMethod method, string path, JsonNode? body = null)
{
    var req = new HttpRequestMessage(method, Api + path);
    if (body != null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
    var r = await http.SendAsync(req);
    var text = await r.Content.ReadAsStringAsync();
    if (!r.IsSuccessStatusCode) throw new Exception($"{method} {path}: {(int)r.StatusCode} {text}");
    return JsonNode.Parse(text)!.AsObject();
}

// Create a monitor, wait for its first check (every 10 s, up to 20 minutes), delete it. → what the check said
async Task<JsonObject> FirstCheck(JsonObject body)
{
    var started = Stopwatch.StartNew();
    var id = (string)(await Call(HttpMethod.Post, "/v1/monitors", body))["monitor_id"]!;
    try
    {
        var m = await Call(HttpMethod.Get, $"/v1/monitors/{id}");
        while ((int)m["checks"]! == 0 && started.Elapsed < TimeSpan.FromMinutes(20))
        {
            await Task.Delay(10000);
            m = await Call(HttpMethod.Get, $"/v1/monitors/{id}");
        }
        var seen = new JsonObject { ["status"] = m["last_status"]?.DeepClone(), ["error"] = m["last_error"]?.DeepClone(), ["seconds"] = (int)Math.Round(started.Elapsed.TotalSeconds) };
        if (m["last_coverage"] is JsonObject c)
        {
            var attempts = new JsonArray();
            foreach (var a in c["attempts"]!.AsArray()) attempts.Add(new JsonObject { ["recipe"] = a!["recipe"]?.DeepClone(), ["outcome"] = a["outcome"]?.DeepClone() });
            seen["coverage"] = new JsonObject
            {
                ["recipe"] = c["recipe"]?.DeepClone(), ["name"] = c["name"]?.DeepClone(), ["attempt"] = c["attempt"]?.DeepClone(),
                ["tried_first"] = c["tried_first"]?.DeepClone(), ["learned"] = c["learned"]?.DeepClone(), ["attempts"] = attempts,
            };
        }
        return seen;
    }
    finally { await Call(HttpMethod.Delete, $"/v1/monitors/{id}"); }
}

var output = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("o"), ["language"] = "csharp", ["url"] = Url };
var watch = new JsonObject { ["url"] = Url, ["format"] = "text", ["every"] = "1h" };
output["plain"] = await FirstCheck(watch);
var best = (JsonObject)watch.DeepClone();
best["browser"] = "best";
output["best"] = await FirstCheck(best);
output["total_s"] = (int)Math.Round(clock.Elapsed.TotalSeconds);
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
