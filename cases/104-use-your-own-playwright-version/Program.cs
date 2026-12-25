// dotnet add package Microsoft.Playwright --version 1.60.0
// env: CDPFLEET_API_KEY
// Playwright's own protocol needs the client and the server on the same Playwright version. This program asks every
// browser which versions it serves, launches with and without `playwright_client`, connects with the installed client
// (1.60) and records what each connect gets: a page, or the 428 playwright_version_mismatch.
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Playwright;

var key = Environment.GetEnvironmentVariable("CDPFLEET_API_KEY")!;
const string Starter = "https://starter.cdpfleet.com";
const string Api = "https://cdpfleet.com";
string[] engineKeys = { "chrome", "edge", "brave", "opera", "whale", "yandex", "chromium", "patchright", "rebrowser", "camoufox", "firefox", "webkit" };
// The installed client's version, major.minor: what `playwright_client` should say.
var v = typeof(IPlaywright).Assembly.GetName().Version!;
var client = $"{v.Major}.{v.Minor}";
var http = new HttpClient();
http.DefaultRequestHeaders.Add("x-api-key", key);
var headers = new Dictionary<string, string> { ["x-api-key"] = key };

async Task<(int Status, JsonObject Body)> Launch(string engine, JsonObject body)
{
    var res = await http.PostAsJsonAsync($"{Starter}/{engine}/session", body);
    return ((int)res.StatusCode, JsonNode.Parse(await res.Content.ReadAsStringAsync())!.AsObject());
}
Task End(string id) => http.DeleteAsync($"{Api}/v1/me/threads/{id}");

// 1. Which versions each browser serves: a version none of them has (1.52) is refused before a browser starts, and
//    the refusal lists the versions that browser does have.
var engines = new JsonArray();
foreach (var e in engineKeys)
{
    var r = await Launch(e, new JsonObject { ["playwright_client"] = "1.52" });
    if (r.Body["sessionId"] is JsonNode id) await End(id.GetValue<string>());
    engines.Add(new JsonObject { ["engine"] = e, ["status"] = r.Status, ["error"] = r.Body["error"]?.DeepClone(), ["supported"] = r.Body["supported"]?.DeepClone() ?? new JsonArray() });
    await Task.Delay(700);
}

// 2. Launch, connect with the installed client, load a page, end the session.
async Task<JsonObject> Attempt(IPlaywright pw, string label, string engine, JsonObject sent)
{
    var r = await Launch(engine, sent);
    var out_ = new JsonObject { ["label"] = label, ["engine"] = engine, ["sent"] = sent.DeepClone(), ["launch_status"] = r.Status, ["error"] = r.Body["error"]?.DeepClone(), ["playwright_version"] = r.Body["playwright_version"]?.DeepClone(), ["connect"] = null };
    if (r.Status != 200)
    {
        out_["supported"] = r.Body["supported"]?.DeepClone();
        await Task.Delay(700);
        return out_;
    }
    var cdp = sent.ContainsKey("cdp");
    var via = cdp ? "cdp" : "playwright";
    var kind = engine is "firefox" or "camoufox" ? pw.Firefox : pw.Chromium;
    try
    {
        var browser = cdp
            ? await pw.Chromium.ConnectOverCDPAsync(r.Body["cdpUrl"]!.GetValue<string>(), new() { Headers = headers })
            : await kind.ConnectAsync(r.Body["wsUrl"]!.GetValue<string>(), new() { Headers = headers, Timeout = 60000 });
        var page = await browser.NewPageAsync();
        await page.GotoAsync("https://example.com/", new() { Timeout = 45000 });
        out_["connect"] = new JsonObject { ["ok"] = true, ["via"] = via, ["title"] = await page.TitleAsync() };
        await browser.CloseAsync();
    }
    catch (PlaywrightException ex)
    {
        var m = ex.Message.Split('\n')[0];
        var code = Regex.Match(m, @"\b(4\d\d)\b");
        var err = Regex.Match(m, "playwright_version_mismatch|unsupported_playwright_version");
        m = Regex.Replace(m, @"wss://\S+ ", "", RegexOptions.None, TimeSpan.FromSeconds(1));
        out_["connect"] = new JsonObject { ["ok"] = false, ["via"] = via, ["status"] = code.Success ? int.Parse(code.Groups[1].Value) : null, ["error"] = err.Success ? err.Value : null, ["message"] = m[..Math.Min(300, m.Length)] };
    }
    await End(r.Body["sessionId"]!.GetValue<string>());
    await Task.Delay(700);
    return out_;
}

using var playwright = await Playwright.CreateAsync();
var label = $"playwright_client {client} (the installed client)";
var attempts = new JsonArray
{
    await Attempt(playwright, "no playwright_client", "firefox", new JsonObject()),
    await Attempt(playwright, "playwright_client 1.64", "firefox", new JsonObject { ["playwright_client"] = "1.64" }),
    await Attempt(playwright, label, "firefox", new JsonObject { ["playwright_client"] = client }),
    await Attempt(playwright, "no playwright_client", "rebrowser", new JsonObject()),
    await Attempt(playwright, label, "rebrowser", new JsonObject { ["playwright_client"] = client }),
    // CDP isn't Playwright's own protocol: any client version connects over CDP (Chromium browsers that offer it).
    await Attempt(playwright, "cdp: true, connect over CDP", "chrome", new JsonObject { ["cdp"] = true }),
};
var output = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("o"), ["language"] = "csharp", ["client"] = client, ["engines"] = engines, ["attempts"] = attempts };
Console.WriteLine(output.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
