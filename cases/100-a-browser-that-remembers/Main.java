// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1. env: CDPFLEET_DEDICATED_API_KEY (a paid plan: private tabs come with paid plans)
// A private tab given to an AI agent and taken back:
//   1. save a private tab (a browser of ours with its own profile) and make an Agent (CDP) link for it;
//   2. the "agent" — here plain Playwright, connectOverCDP on the link — sets a cookie and leaves on another page;
//   3. while it drives, the owner asks for a link to watch it;
//   4. the agent lets go, the owner turns the link off;
//   5. the owner reopens the tab from code: it comes back on the agent's page, with the agent's cookie;
//   6. the tab is deleted (profile and all).
import com.google.gson.*;
import com.microsoft.playwright.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_DEDICATED_API_KEY");
  static final String API = "https://cdpfleet.com";
  static final String START = "https://httpbin.org/cookies";
  static final String BOOK = "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html";
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final long T0 = System.currentTimeMillis();
  static final JsonArray STEPS = new JsonArray();
  static int lastStatus;

  static double at() { return Math.round((System.currentTimeMillis() - T0) / 100.0) / 10.0; }

  static JsonObject call(String method, String path, String body) throws Exception {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(API + path)).timeout(Duration.ofSeconds(90)).header("x-api-key", KEY);
    if (body != null) b.header("content-type", "application/json");
    b.method(method, body != null ? HttpRequest.BodyPublishers.ofString(body) : HttpRequest.BodyPublishers.noBody());
    HttpResponse<String> r = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    lastStatus = r.statusCode();
    try { return JsonParser.parseString(r.body()).getAsJsonObject(); } catch (Exception e) { return new JsonObject(); }
  }

  static JsonObject cookies(Page page) {
    return JsonParser.parseString(page.locator("body").innerText()).getAsJsonObject().getAsJsonObject("cookies");
  }

  static JsonObject findTab(String id) throws Exception {
    for (JsonElement e : call("GET", "/v1/me/private-tabs", null).getAsJsonArray("tabs")) {
      if (e.getAsJsonObject().get("id").getAsString().equals(id)) return e.getAsJsonObject();
    }
    throw new RuntimeException("tab not found");
  }

  static JsonElement label(JsonObject o) {
    return o.has("driver") && o.get("driver").isJsonObject() ? o.getAsJsonObject("driver").get("label") : JsonNull.INSTANCE;
  }

  static JsonObject step(String name) {
    JsonObject s = new JsonObject();
    s.addProperty("step", name);
    s.addProperty("at_s", at());
    STEPS.add(s);
    return s;
  }

  public static void main(String[] args) throws Exception {
    String cookie = "java-" + System.currentTimeMillis(); // a value only this run knows
    JsonObject out = new JsonObject();
    out.addProperty("measured_at", Instant.now().toString());
    out.addProperty("language", "java");
    out.add("steps", STEPS);

    // 1. A private tab and an Agent (CDP) link to it: 10 minutes of browser time, valid for an hour.
    JsonObject tab = call("POST", "/v1/me/private-tabs", "{\"name\": \"case 100 java\", \"url\": \"" + START + "\"}").getAsJsonObject("tab");
    JsonObject s = step("save the tab");
    s.addProperty("status", lastStatus);
    s.add("browser", tab.get("browser"));
    s.add("start_page", tab.get("url"));
    String id = tab.get("id").getAsString();
    try {
      JsonObject link = call("POST", "/v1/me/private-tabs/" + id + "/shares",
          "{\"mode\": \"cdp\", \"minutes\": 10, \"expires_in_hours\": 1, \"label\": \"case 100 agent\"}").getAsJsonObject("share");
      String cdpUrl = link.get("cdp_url").getAsString();
      // The link is a key to the tab: print its host only.
      s = step("make an agent link");
      s.addProperty("status", lastStatus);
      s.add("mode", link.get("mode"));
      s.add("minutes", link.get("minutes"));
      s.addProperty("link_host", URI.create(cdpUrl).getHost());

      try (Playwright playwright = Playwright.create()) {
        // 2. The agent: any CDP client given the link. Its first read of <link>/json/version opens the tab.
        long t = System.currentTimeMillis();
        Browser agent = playwright.chromium().connectOverCDP(cdpUrl);
        BrowserContext context = agent.contexts().get(0);
        Page page = context.pages().isEmpty() ? context.newPage() : context.pages().get(0);
        s = step("agent connects");
        s.addProperty("connect_ms", System.currentTimeMillis() - t);
        s.addProperty("contexts", agent.contexts().size());
        page.navigate("https://httpbin.org/cookies/set?case100=" + cookie);
        s = step("agent sets a cookie");
        s.addProperty("url", page.url());
        s.add("cookies", cookies(page));

        // 3. The owner watches while the agent drives.
        JsonObject watch = call("POST", "/v1/me/private-tabs/" + id + "/watch", "{}");
        s = step("owner asks to watch");
        s.addProperty("status", lastStatus);
        s.add("driver", label(watch));
        s.addProperty("watch_link_host", watch.has("watch_url") ? URI.create(watch.get("watch_url").getAsString()).getHost() : null);

        page.navigate(BOOK);
        s = step("agent opens a book page");
        s.addProperty("url", page.url());
        s.addProperty("title", page.title());
        s.addProperty("price", page.locator(".price_color").first().innerText());
        agent.close(); // the agent lets go; the tab stays open on the link's minutes until the link is turned off
        JsonObject after = findTab(id);
        s = step("agent disconnects");
        JsonElement sess = after.get("session");
        s.add("saved_page", sess != null && sess.isJsonObject()
            ? sess.getAsJsonObject().getAsJsonArray("pages").get(sess.getAsJsonObject().get("active").getAsInt()).getAsJsonObject().get("url") : JsonNull.INSTANCE);
        s.add("driver", label(after));

        // 4. The owner turns the link off, which ends the tab's browser and keeps where it was.
        call("DELETE", "/v1/me/private-tabs/" + id + "/shares/" + link.get("id").getAsString(), null);
        int revoked = lastStatus;
        JsonObject off = findTab(id);
        s = step("owner turns the link off");
        s.addProperty("status", revoked);
        s.add("driver", label(off));
        s.add("resume_url", off.get("resume_url"));
        s.addProperty("links_left", off.getAsJsonArray("shares").size());

        // 5. The owner reopens it from code (what MCP open_private_tab does): the tab's launch options, a session with them.
        t = System.currentTimeMillis();
        JsonObject opts = call("POST", "/v1/me/private-tabs/" + id + "/launch", "{}");
        JsonObject launch = new JsonObject();
        launch.addProperty("headless", "new");
        for (Map.Entry<String, JsonElement> e : opts.getAsJsonObject("launch").entrySet()) launch.add(e.getKey(), e.getValue()); // profile, proxy
        // The link's browser takes a moment to end after the link is turned off: until then the profile is in use (409).
        HttpResponse<String> res;
        int busy = 0;
        while (true) {
          res = HTTP.send(HttpRequest.newBuilder(URI.create("https://starter.cdpfleet.com/" + opts.get("browser").getAsString() + "/session"))
              .header("x-api-key", KEY).header("content-type", "application/json")
              .POST(HttpRequest.BodyPublishers.ofString(launch.toString())).build(), HttpResponse.BodyHandlers.ofString());
          if (res.statusCode() != 409 || busy >= 30) break;
          busy++;
          Thread.sleep(1000);
        }
        if (res.statusCode() != 200) throw new RuntimeException("launch failed: " + res.statusCode() + " " + res.body());
        String wsUrl = JsonParser.parseString(res.body()).getAsJsonObject().get("wsUrl").getAsString();
        Browser owner = playwright.chromium().connect(wsUrl, new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", KEY)));
        BrowserContext mine = owner.contexts().isEmpty() ? owner.newContext() : owner.contexts().get(0);
        Page p2 = mine.newPage();
        p2.navigate(opts.get("url").getAsString());
        s = step("owner reopens the tab");
        s.addProperty("reopen_ms", System.currentTimeMillis() - t);
        s.addProperty("profile_in_use_retries", busy);
        s.add("browser", opts.get("browser"));
        s.addProperty("url", p2.url());
        s.addProperty("title", p2.title());
        s.add("proxy", opts.getAsJsonObject("launch").get("proxy"));
        p2.navigate(START);
        s = step("owner reads the cookies");
        s.add("cookies", cookies(p2));
        owner.close();
        call("DELETE", "/v1/me/private-tabs/" + id + "/driver", null);
      }
    } finally {
      // 6. Delete the tab and its profile.
      call("DELETE", "/v1/me/private-tabs/" + id, null);
      s = step("delete the tab");
      s.addProperty("status", lastStatus);
    }
    out.addProperty("cookie_value", cookie);
    out.addProperty("total_s", at());
    System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().serializeNulls().create().toJson(out));
  }
}
