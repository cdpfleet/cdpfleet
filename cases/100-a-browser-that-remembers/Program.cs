// dotnet add package Microsoft.Playwright --version 1.60.0. env: CDPFLEET_DEDICATED_API_KEY (a paid plan: private tabs come with paid plans)
// A private tab given to an AI agent and taken back:
//   1. save a private tab (a browser of ours with its own profile) and make an Agent (CDP) link for it;
//   2. the "agent" — here plain Playwright, ConnectOverCDPAsync on the link — sets a cookie and leaves on another page;
//   3. while it drives, the owner asks for a link to watch it;
//   4. the agent lets go, the owner turns the link off;
//   5. the owner reopens the tab from code: it comes back on the agent's page, with the agent's cookie;
//   6. the tab is deleted (profile and all).
using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Playwright;

var key = Environment.GetEnvironmentVariable("CDPFLEET_DEDICATED_API_KEY")!;
const string Api = "https://cdpfleet.com";
const string Start = "https://httpbin.org/cookies";
const string Book = "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html";
var cookie = $"csharp-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}"; // a value only this run knows
var clock = Stopwatch.StartNew();
double At() => Math.Round(clock.Elapsed.TotalSeconds, 1);
using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(90) };
http.DefaultRequestHeaders.Add("x-api-key", key);
var lastStatus = 0;

async Task<JsonObject> Call(HttpMethod method, string path, object? body = null)
{
    var req = new HttpRequestMessage(method, Api + path);
    if (body != null) req.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
    var r = await http.SendAsync(req);
    lastStatus = (int)r.StatusCode;
    try { return JsonNode.Parse(await r.Content.ReadAsStringAsync())!.AsObject(); } catch { return new JsonObject(); }
}
async Task<JsonNode?> Cookies(IPage page) => JsonNode.Parse(await page.Locator("body").InnerTextAsync())!["cookies"]!.DeepClone();
async Task<JsonObject> FindTab(string id) =>
    (await Call(HttpMethod.Get, "/v1/me/private-tabs"))["tabs"]!.AsArray().First(x => (string)x!["id"]! == id)!.AsObject();
JsonNode? Label(JsonObject o) => o["driver"] is JsonObject d ? d["label"]?.DeepClone() : null;
string? HostOf(JsonNode? u) => u is null ? null : new Uri((string)u!).Host;

var steps = new JsonArray();
var outp = new JsonObject { ["measured_at"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"), ["language"] = "csharp", ["steps"] = steps };
JsonObject Step(string name) { var s = new JsonObject { ["step"] = name, ["at_s"] = At() }; steps.Add(s); return s; }

// 1. A private tab and an Agent (CDP) link to it: 10 minutes of browser time, valid for an hour.
var tab = (await Call(HttpMethod.Post, "/v1/me/private-tabs", new { name = "case 100 csharp", url = Start }))["tab"]!.AsObject();
var s = Step("save the tab");
s["status"] = lastStatus; s["browser"] = tab["browser"]!.DeepClone(); s["start_page"] = tab["url"]!.DeepClone();
var id = (string)tab["id"]!;
try
{
    var link = (await Call(HttpMethod.Post, $"/v1/me/private-tabs/{id}/shares", new { mode = "cdp", minutes = 10, expires_in_hours = 1, label = "case 100 agent" }))["share"]!.AsObject();
    var cdpUrl = (string)link["cdp_url"]!;
    // The link is a key to the tab: print its host only.
    s = Step("make an agent link");
    s["status"] = lastStatus; s["mode"] = link["mode"]!.DeepClone(); s["minutes"] = link["minutes"]!.DeepClone(); s["link_host"] = new Uri(cdpUrl).Host;

    using var playwright = await Playwright.CreateAsync();
    // 2. The agent: any CDP client given the link. Its first read of <link>/json/version opens the tab.
    var sw = Stopwatch.StartNew();
    var agent = await playwright.Chromium.ConnectOverCDPAsync(cdpUrl);
    var context = agent.Contexts[0];
    var page = context.Pages.Count > 0 ? context.Pages[0] : await context.NewPageAsync();
    s = Step("agent connects");
    s["connect_ms"] = sw.ElapsedMilliseconds; s["contexts"] = agent.Contexts.Count;
    await page.GotoAsync($"https://httpbin.org/cookies/set?case100={cookie}");
    s = Step("agent sets a cookie");
    s["url"] = page.Url; s["cookies"] = await Cookies(page);

    // 3. The owner watches while the agent drives.
    var watch = await Call(HttpMethod.Post, $"/v1/me/private-tabs/{id}/watch", new { });
    s = Step("owner asks to watch");
    s["status"] = lastStatus; s["driver"] = Label(watch); s["watch_link_host"] = HostOf(watch["watch_url"]);

    await page.GotoAsync(Book);
    s = Step("agent opens a book page");
    s["url"] = page.Url; s["title"] = await page.TitleAsync(); s["price"] = await page.Locator(".price_color").First.InnerTextAsync();
    await agent.CloseAsync(); // the agent lets go; the tab stays open on the link's minutes until the link is turned off
    var after = await FindTab(id);
    s = Step("agent disconnects");
    s["saved_page"] = after["session"] is JsonObject sess ? sess["pages"]![(int)sess["active"]!]!["url"]!.DeepClone() : null;
    s["driver"] = Label(after);

    // 4. The owner turns the link off, which ends the tab's browser and keeps where it was.
    await Call(HttpMethod.Delete, $"/v1/me/private-tabs/{id}/shares/{(string)link["id"]!}");
    var revoked = lastStatus;
    var off = await FindTab(id);
    s = Step("owner turns the link off");
    s["status"] = revoked; s["driver"] = Label(off); s["resume_url"] = off["resume_url"]!.DeepClone(); s["links_left"] = off["shares"]!.AsArray().Count;

    // 5. The owner reopens it from code (what MCP open_private_tab does): the tab's launch options, a session with them.
    sw.Restart();
    var opts = await Call(HttpMethod.Post, $"/v1/me/private-tabs/{id}/launch", new { });
    var launch = new JsonObject { ["headless"] = "new" };
    foreach (var (k, v) in opts["launch"]!.AsObject()) launch[k] = v!.DeepClone(); // profile, proxy
    // The link's browser takes a moment to end after the link is turned off: until then the profile is in use (409).
    HttpResponseMessage res;
    var busy = 0;
    while (true)
    {
        res = await http.PostAsync($"https://starter.cdpfleet.com/{(string)opts["browser"]!}/session",
            new StringContent(launch.ToJsonString(), Encoding.UTF8, "application/json"));
        if ((int)res.StatusCode != 409 || busy >= 30) break;
        busy++;
        await Task.Delay(1000);
    }
    if (!res.IsSuccessStatusCode) throw new Exception($"launch failed: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync()}");
    var wsUrl = (string)JsonNode.Parse(await res.Content.ReadAsStringAsync())!["wsUrl"]!;
    var owner = await playwright.Chromium.ConnectAsync(wsUrl, new BrowserTypeConnectOptions { Headers = new Dictionary<string, string> { ["x-api-key"] = key } });
    var mine = owner.Contexts.Count > 0 ? owner.Contexts[0] : await owner.NewContextAsync();
    var p2 = await mine.NewPageAsync();
    await p2.GotoAsync((string)opts["url"]!);
    s = Step("owner reopens the tab");
    s["reopen_ms"] = sw.ElapsedMilliseconds; s["profile_in_use_retries"] = busy; s["browser"] = opts["browser"]!.DeepClone();
    s["url"] = p2.Url; s["title"] = await p2.TitleAsync(); s["proxy"] = opts["launch"]!["proxy"]!.DeepClone();
    await p2.GotoAsync(Start);
    s = Step("owner reads the cookies");
    s["cookies"] = await Cookies(p2);
    await owner.CloseAsync();
    await Call(HttpMethod.Delete, $"/v1/me/private-tabs/{id}/driver");
}
finally
{
    // 6. Delete the tab and its profile.
    await Call(HttpMethod.Delete, $"/v1/me/private-tabs/{id}");
    s = Step("delete the tab");
    s["status"] = lastStatus;
}
outp["cookie_value"] = cookie;
outp["total_s"] = At();
Console.WriteLine(outp.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
