// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1. env: CDPFLEET_DEDICATED_API_KEY (Reach a protected page comes with paid plans)
// A marketplace search behind a bot check, three ways, one after another:
//   1. plain: a headless Chrome of ours opens it straight away;
//   2. Reach a protected page: the tool tries its browser setups one by one, each on a fresh residential IP, until
//      one gets through, and hands back how (browser, launch options, proxy token, cookies, browser identity);
//   3. reuse: your own Playwright session started with what it handed back opens the page again.
import com.google.gson.*;
import com.microsoft.playwright.*;
import com.microsoft.playwright.options.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_DEDICATED_API_KEY");
  static final String API = "https://cdpfleet.com";
  static final String URL = "https://www.etsy.com/search?q=desk%20lamp";
  static final HttpClient HTTP = HttpClient.newHttpClient();

  static JsonObject call(String method, String url, String body) throws Exception {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(180)).header("x-api-key", KEY);
    if (body != null) b.header("content-type", "application/json");
    b.method(method, body != null ? HttpRequest.BodyPublishers.ofString(body) : HttpRequest.BodyPublishers.noBody());
    HttpResponse<String> r = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    if (r.statusCode() >= 400) throw new RuntimeException(method + " " + url + ": " + r.statusCode() + " " + r.body());
    return JsonParser.parseString(r.body()).getAsJsonObject();
  }

  static Browser session(Playwright p, String engine, JsonObject launch) throws Exception {
    String ws = call("POST", "https://starter.cdpfleet.com/" + engine + "/session", launch.toString()).get("wsUrl").getAsString();
    BrowserType family = engine.equals("camoufox") || engine.equals("firefox") ? p.firefox() : p.chromium();
    return family.connect(ws, new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", KEY)));
  }

  static String lastError; // the first line of the last navigation error, or null

  static Response go(Page page, String url) {
    Response res = null;
    lastError = null;
    try { res = page.navigate(url, new Page.NavigateOptions().setWaitUntil(WaitUntilState.DOMCONTENTLOADED).setTimeout(60000)); }
    catch (PlaywrightException e) {
      // Java's message starts "Error {" and puts the browser's own error on the "message=" line.
      String m = e.getMessage();
      int at = m.indexOf("message='");
      m = (at >= 0 ? m.substring(at + 9) : m).split("\n")[0];
      lastError = m.substring(0, Math.min(160, m.length()));
    }
    page.waitForTimeout(5000);
    return res;
  }

  // Reached = an answer below 400 with more than 1,500 characters of text (the tool's own rule).
  static JsonObject look(Page page, Response res, long started) {
    String text = "";
    try { text = page.locator("body").innerText(); } catch (PlaywrightException e) { }
    JsonObject o = new JsonObject();
    if (res != null) o.addProperty("http_status", res.status()); else o.add("http_status", JsonNull.INSTANCE);
    o.addProperty("title", page.title());
    o.addProperty("text_chars", text.length());
    o.addProperty("mentions_query", text.toLowerCase().contains("desk lamp"));
    o.addProperty("seconds", Math.round((System.currentTimeMillis() - started) / 100.0) / 10.0);
    return o;
  }

  static JsonElement or(JsonObject o, String k) { return o != null && o.has(k) ? o.get(k) : JsonNull.INSTANCE; }

  public static void main(String[] args) throws Exception {
    long t0 = System.currentTimeMillis();
    JsonObject out = new JsonObject();
    out.addProperty("measured_at", Instant.now().toString());
    out.addProperty("language", "java");
    out.addProperty("url", URL);
    try (Playwright p = Playwright.create()) {
      // 1. Plain: headless Chrome on the plan's own exit, straight to the page.
      long started = System.currentTimeMillis();
      JsonObject headless = new JsonObject();
      headless.addProperty("headless", "new");
      Browser plain = session(p, "chrome", headless);
      try {
        Page page = plain.newContext().newPage();
        out.add("plain", look(page, go(page, URL), started));
      } finally { plain.close(); }

      // 2. Reach a protected page. A run takes minutes: the first answer is usually 202, then poll the run.
      JsonObject body = JsonParser.parseString("{\"url\":\"" + URL + "\",\"country\":\"us\",\"max_attempts\":6,\"expect\":{\"text\":\"desk lamp\"}}").getAsJsonObject();
      JsonObject run = call("POST", API + "/v1/tools/reach-page", body.toString());
      while (run.has("status") && (run.get("status").getAsString().equals("running") || run.get("status").getAsString().equals("queued"))) {
        run = call("GET", API + "/v1/tools/runs/" + run.get("run_id").getAsString() + "?wait=50", null);
      }
      JsonObject r = run.has("result") && run.get("result").isJsonObject() ? run.getAsJsonObject("result") : new JsonObject();
      JsonObject reuse = r.has("reuse") && r.get("reuse").isJsonObject() ? r.getAsJsonObject("reuse") : null;
      boolean ok = r.has("ok") && r.get("ok").getAsBoolean();
      JsonObject reach = new JsonObject();
      reach.addProperty("ok", ok);
      reach.add("learned", or(r, "learned"));
      reach.add("tried_first", r.has("order") && r.getAsJsonArray("order").size() > 0 ? r.getAsJsonArray("order").get(0) : JsonNull.INSTANCE);
      JsonArray attempts = new JsonArray();
      if (r.has("attempts")) for (JsonElement e : r.getAsJsonArray("attempts")) {
        JsonObject a = e.getAsJsonObject(), x = new JsonObject();
        for (String k : new String[] {"recipe", "outcome", "where", "http_status"}) x.add(k, or(a, k));
        x.add("block", a.has("block") && a.get("block").isJsonObject() ? or(a.getAsJsonObject("block"), "vendor") : JsonNull.INSTANCE);
        x.add("seconds", or(a, "seconds"));
        attempts.add(x);
      }
      reach.add("attempts", attempts);
      reach.add("winner", r.has("strategy_used") ? or(r.getAsJsonObject("strategy_used"), "recipe") : JsonNull.INSTANCE);
      reach.add("engine", or(reuse, "browser"));
      reach.add("seconds", or(r, "seconds"));
      reach.add("resi_mb", or(r, "resi_mb"));
      reach.addProperty("cookies", r.has("cookies") && r.get("cookies").isJsonObject() ? r.getAsJsonObject("cookies").getAsJsonArray("cookies").size() : 0);
      reach.addProperty("has_ua_override", reuse != null && reuse.has("user_agent_override"));
      reach.add("expires_at", or(reuse, "expires_at"));
      out.add("reach", reach);

      // 3. Reuse: the same browser, launch options and sticky residential IP (the proxy token), the run's cookies,
      //    and, for Chromium setups, its context options and browser identity. Valid while that IP lives.
      //    The sticky exit can fail a connection now and then (a TLS or tunnel error page): then try once more on the same IP.
      if (ok && reuse != null) {
        String engine = reuse.get("browser").getAsString();
        JsonArray failed = new JsonArray();
        out.add("reuse_failed", failed);
        for (int n = 1; n <= 2; n++) {
          started = System.currentTimeMillis();
          Browser own = session(p, engine, reuse.getAsJsonObject("launch"));
          JsonObject seen;
          try {
            // Chromium setups hand back their context options (locale, timezone, screen); Camoufox makes its own from the IP.
            Browser.NewContextOptions opts = new Browser.NewContextOptions().setStorageState(r.get("cookies").toString());
            JsonObject c = reuse.has("context") && reuse.get("context").isJsonObject() ? reuse.getAsJsonObject("context") : new JsonObject();
            if (c.has("locale")) opts.setLocale(c.get("locale").getAsString());
            if (c.has("timezoneId")) opts.setTimezoneId(c.get("timezoneId").getAsString());
            if (c.has("userAgent")) opts.setUserAgent(c.get("userAgent").getAsString());
            if (c.has("viewport")) opts.setViewportSize(c.getAsJsonObject("viewport").get("width").getAsInt(), c.getAsJsonObject("viewport").get("height").getAsInt());
            if (c.has("screen")) opts.setScreenSize(c.getAsJsonObject("screen").get("width").getAsInt(), c.getAsJsonObject("screen").get("height").getAsInt());
            if (c.has("deviceScaleFactor")) opts.setDeviceScaleFactor(c.get("deviceScaleFactor").getAsDouble());
            if (c.has("isMobile")) opts.setIsMobile(c.get("isMobile").getAsBoolean());
            if (c.has("hasTouch")) opts.setHasTouch(c.get("hasTouch").getAsBoolean());
            BrowserContext context = own.newContext(opts);
            Page page = context.newPage();
            if (reuse.has("user_agent_override")) context.newCDPSession(page).send("Emulation.setUserAgentOverride", reuse.getAsJsonObject("user_agent_override"));
            Response res = go(page, r.get("final_url").getAsString());
            String error = lastError;
            seen = look(page, res, started);
            seen.addProperty("browser", engine);
            seen.addProperty("try", n);
            seen.addProperty("error", error);
          } finally { own.close(); }
          boolean good = seen.get("http_status").isJsonPrimitive() && seen.get("http_status").getAsInt() == 200 && seen.get("text_chars").getAsInt() > 1500;
          if (good || n == 2) { out.add("reuse", seen); break; }
          failed.add(seen);
        }
      }
    }
    out.addProperty("total_s", Math.round((System.currentTimeMillis() - t0) / 1000.0));
    System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().serializeNulls().create().toJson(out));
  }
}
