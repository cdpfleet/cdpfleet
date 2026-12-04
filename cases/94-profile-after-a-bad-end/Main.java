// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1. env: CDPFLEET_DEDICATED_API_KEY, PROXY_URL
import com.google.gson.*;
import com.microsoft.playwright.*;
import java.net.URI;
import java.net.http.*;
import java.security.SecureRandom;
import java.util.*;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_DEDICATED_API_KEY");
  static final String PROXY = System.getenv("PROXY_URL");
  static final String NAME = "case94-java-" + HexFormat.of().formatHex(SecureRandom.getSeed(4)); // one profile per run
  static final String SITE = "https://httpbin.org/html";
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final Gson GSON = new Gson();
  // The ways a session ends, in order: {end, how, launch options as JSON, seconds before the crash}.
  // Each launch first reads what the previous end left, then writes its own values.
  static final String[][] ENDS = {
    {"close", "browser.close()", "{}", "0"},
    {"idle", "inactivity_timeout 20 s", "{\"inactivity_timeout\":\"20s\"}", "0"},
    {"kill", "DELETE /v1/me/threads/{id}", "{}", "0"},
    {"crash_now", "browser crash right after the write", "{\"cdp\":true}", "0"},
    {"crash_after_35s", "browser crash 35 s after the write", "{\"cdp\":true}", "35"},
  };
  // A login cookie (with an expiry, as "Remember me" sets) and a localStorage value, both tagged.
  static final String WRITE_JS = "(tag) => { document.cookie = `login=${tag}; max-age=2592000; path=/`; localStorage.setItem('cart', tag); }";
  static final String READ_JS = "() => ({ cookie: (document.cookie.match(/(?:^|; )login=([^;]+)/) || [])[1] ?? null, local: localStorage.getItem('cart') })";

  static HttpResponse<String> api(String method, String path) throws Exception {
    return HTTP.send(HttpRequest.newBuilder(URI.create("https://cdpfleet.com" + path)).header("x-api-key", KEY)
        .method(method, HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
  }

  static JsonObject profileInfo() throws Exception {
    JsonObject body = JsonParser.parseString(api("GET", "/v1/me/profiles").body()).getAsJsonObject();
    for (JsonElement p : body.getAsJsonArray("profiles")) if (p.getAsJsonObject().get("name").getAsString().equals(NAME)) return p.getAsJsonObject();
    return null;
  }

  // The node saves the profile once the session's browser has exited: wait for the next version.
  static JsonElement waitForVersion(int version, long since) throws Exception {
    for (int i = 0; i < 90; i++) {
      JsonObject p = profileInfo();
      if (p != null && p.get("version").getAsInt() >= version && !p.get("in_use").getAsBoolean()) {
        JsonObject s = new JsonObject();
        s.add("version", p.get("version"));
        s.add("bytes", p.get("bytes"));
        s.add("last_error", p.get("last_error"));
        s.addProperty("save_s", Math.round((System.currentTimeMillis() - since) / 100.0) / 10.0);
        return s;
      }
      Thread.sleep(2000);
    }
    return JsonNull.INSTANCE;
  }

  static String endReason(String sessionId) throws Exception {
    for (int i = 0; i < 15; i++) {
      JsonObject body = JsonParser.parseString(api("GET", "/v1/me/sessions?limit=50").body()).getAsJsonObject();
      for (JsonElement e : body.getAsJsonArray("sessions")) {
        JsonObject s = e.getAsJsonObject();
        if (s.has("session_id") && s.get("session_id").getAsString().equals(sessionId) && s.has("end_reason") && !s.get("end_reason").isJsonNull()) return s.get("end_reason").getAsString();
      }
      Thread.sleep(2000);
    }
    return null;
  }

  record Session(String id, Browser browser, Page page) {}

  // Launch Chrome with the profile; a just-ended session can hold the profile or the fleet can be full for a moment.
  static Session launch(Playwright pw, String extraJson) throws Exception {
    JsonObject req = JsonParser.parseString(extraJson).getAsJsonObject();
    req.addProperty("proxy", PROXY);
    req.addProperty("headless", true);
    req.addProperty("profile", NAME);
    boolean cdp = req.has("cdp") && req.get("cdp").getAsBoolean();
    for (int attempt = 1; ; attempt++) {
      HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create("https://starter.cdpfleet.com/chrome/session"))
          .header("x-api-key", KEY).header("content-type", "application/json")
          .POST(HttpRequest.BodyPublishers.ofString(GSON.toJson(req))).build(), HttpResponse.BodyHandlers.ofString());
      JsonObject body = JsonParser.parseString(res.body()).getAsJsonObject();
      if (res.statusCode() == 200) {
        Browser browser = cdp
            ? pw.chromium().connectOverCDP(body.get("cdpUrl").getAsString(), new BrowserType.ConnectOverCDPOptions().setHeaders(Map.of("x-api-key", KEY)))
            : pw.chromium().connect(body.get("wsUrl").getAsString(), new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", KEY)));
        BrowserContext context = browser.contexts().get(0); // the profile: a newContext() would not be saved
        Page page = context.pages().isEmpty() ? context.newPage() : context.pages().get(0);
        return new Session(body.get("sessionId").getAsString(), browser, page);
      }
      if (attempt == 6 || !List.of(409, 429, 503).contains(res.statusCode())) throw new RuntimeException("launch " + res.statusCode() + " " + res.body());
      Thread.sleep(1000L * Long.parseLong(res.headers().firstValue("retry-after").orElse("5")));
    }
  }

  // Proxies drop a tunnel now and then: up to two retries.
  static void go(Page page, String url) throws Exception {
    for (int attempt = 1; ; attempt++) {
      try { page.navigate(url, new Page.NavigateOptions().setTimeout(60000)); return; }
      catch (PlaywrightException err) { if (attempt == 3) throw err; Thread.sleep(2000); }
    }
  }

  static void write(Page page, String tag) throws Exception { go(page, SITE); page.evaluate(WRITE_JS, tag); }

  static JsonElement read(Page page) throws Exception { go(page, SITE); return GSON.toJsonTree(page.evaluate(READ_JS)); }

  public static void main(String[] args) throws Exception {
    JsonObject out = new JsonObject();
    out.addProperty("profile_name_prefix", "case94-");
    out.addProperty("engine", "chrome");
    JsonArray ends = new JsonArray();
    try (Playwright pw = Playwright.create()) {
      try {
        // Baseline: version 1 with tag "base", ended cleanly.
        Session s0 = launch(pw, "{}");
        write(s0.page(), "base");
        s0.browser().close();
        out.add("baseline", waitForVersion(1, System.currentTimeMillis()));

        String expected = "base";
        for (String[] e : ENDS) {
          Session s = launch(pw, e[2]);
          JsonObject row = new JsonObject();
          row.addProperty("end", e[0]);
          row.addProperty("how", e[1]);
          row.add("found_at_start", read(s.page()));
          row.addProperty("expected_at_start", expected);
          write(s.page(), e[0]);
          JsonObject p = profileInfo();
          int before = p == null ? 0 : p.get("version").getAsInt();
          long t = System.currentTimeMillis();
          switch (e[0]) {
            case "close" -> s.browser().close();
            case "idle" -> { } // nothing more: the session ends itself 20 s after the last activity
            case "kill" -> row.addProperty("kill_status", api("DELETE", "/v1/me/threads/" + s.id()).statusCode());
            default -> {
              Thread.sleep(1000L * Integer.parseInt(e[3]));
              CDPSession cdp = s.browser().newBrowserCDPSession();
              try { cdp.send("Browser.crash"); } catch (PlaywrightException ignored) { } // the browser dies before it can answer
            }
          }
          row.add("saved", waitForVersion(before + 1, t));
          row.addProperty("end_reason", endReason(s.id()));
          try { s.browser().close(); } catch (PlaywrightException ignored) { }
          ends.add(row);
          expected = e[0];
        }
        // What each end left is what the next launch found; the last end's is read by one more launch.
        for (int i = 0; i + 1 < ends.size(); i++) ends.get(i).getAsJsonObject().add("came_back", ends.get(i + 1).getAsJsonObject().get("found_at_start"));
        Session last = launch(pw, "{}");
        ends.get(ends.size() - 1).getAsJsonObject().add("came_back", read(last.page()));
        last.browser().close();
      } finally {
        out.add("ends", ends);
        out.addProperty("node_crash", "not reproduced");
        for (int i = 0; i < 60; i++) {
          JsonObject p = profileInfo();
          if (p == null || !p.get("in_use").getAsBoolean()) break;
          Thread.sleep(2000);
        }
        int status = api("DELETE", "/v1/me/profiles/" + NAME).statusCode();
        out.addProperty("deleted", status == 200 && profileInfo() == null);
      }
    }
    System.out.println(new GsonBuilder().setPrettyPrinting().serializeNulls().create().toJson(out));
  }
}
