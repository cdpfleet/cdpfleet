// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1. env: CDPFLEET_API_KEY
// Five public pages, one after another in one browser: each loaded with everything, again with everything (how much a
// page changes by itself), then once per category blocked — the categories and rules of the What can be blocked tool.
import com.google.gson.*;
import com.microsoft.playwright.*;
import com.microsoft.playwright.options.*;
import java.net.URI;
import java.net.http.*;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;
import java.util.function.Consumer;
import java.util.function.Predicate;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final String[][] PAGES = {
      {"news front page", "https://www.theguardian.com/international"},
      {"docs page", "https://developer.mozilla.org/en-US/docs/Web/HTML"},
      {"Wikipedia article", "https://en.wikipedia.org/wiki/Web_scraping"},
      {"shop category page", "https://www.ikea.com/us/en/cat/chairs-fu002/"},
      {"scraping sandbox", "https://books.toscrape.com/"},
  };
  // The tool's "trackers" hosts (analytics, ads, tag managers); a host matches itself and its subdomains.
  static final List<String> TRACKERS = List.of("google-analytics.com", "analytics.google.com", "googletagmanager.com", "doubleclick.net",
      "googlesyndication.com", "googleadservices.com", "adservice.google.com", "facebook.net", "connect.facebook.net", "hotjar.com",
      "clarity.ms", "segment.io", "segment.com", "mixpanel.com", "amplitude.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com",
      "adnxs.com", "amazon-adsystem.com", "scorecardresearch.com", "quantserve.com", "bat.bing.com", "ads-twitter.com", "ads.linkedin.com",
      "snap.licdn.com", "analytics.tiktok.com", "ct.pinterest.com", "tealiumiq.com", "adobedtm.com", "newrelic.com", "nr-data.net",
      "fullstory.com", "mouseflow.com", "chartbeat.com", "heapanalytics.com", "yieldmo.com", "pubmatic.com", "rubiconproject.com",
      "openx.net", "casalemedia.com", "adsrvr.org");

  static boolean isTracker(String url) {
    String host;
    try { host = URI.create(url).getHost(); } catch (IllegalArgumentException e) { return false; }
    if (host == null) return false;
    return TRACKERS.stream().anyMatch(h -> host.equals(h) || host.endsWith("." + h));
  }

  // Which category a request belongs to; a request can be in two (a tracker's image).
  static final LinkedHashMap<String, Predicate<Request>> CATEGORIES = new LinkedHashMap<>();
  static {
    CATEGORIES.put("images", r -> r.resourceType().equals("image"));
    CATEGORIES.put("fonts", r -> r.resourceType().equals("font"));
    CATEGORIES.put("media", r -> r.resourceType().equals("media"));
    CATEGORIES.put("trackers", r -> isTracker(r.url()));
    CATEGORIES.put("stylesheets", r -> r.resourceType().equals("stylesheet"));
  }
  // The share of pixels whose colour moved by more than 48 (sum over R, G, B): the tool's measure, run in the browser.
  static final String DIFF = """
      async ([a, b]) => {
        const pixels = async (b64) => {
          const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
          const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
          g.drawImage(img, 0, 0);
          return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
        };
        const x = await pixels(a), y = await pixels(b);
        const w = Math.min(x.w, y.w), h = Math.min(x.h, y.h), total = Math.max(x.w, y.w) * Math.max(x.h, y.h);
        let changed = total - w * h;
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
          const i = (r * x.w + c) * 4, j = (r * y.w + c) * 4;
          if (Math.abs(x.d[i] - y.d[j]) + Math.abs(x.d[i + 1] - y.d[j + 1]) + Math.abs(x.d[i + 2] - y.d[j + 2]) > 48) changed++;
        }
        return changed / total;
      }""";

  static String verdict(double d) { return d < 0.01 ? "same" : d < 0.05 ? "small changes" : "changes the page"; }
  static double round(double x, int places) { double p = Math.pow(10, places); return Math.round(x * p) / p; }

  record Loaded(Integer status, String title, String shot, int requests, long bytes, int blocked, JsonObject by) {}

  // One load in a fresh context (empty cache): every byte on the wire, by category, and a screenshot.
  static Loaded load(Browser browser, String url, String block) {
    BrowserContext context = browser.newContext(new Browser.NewContextOptions().setViewportSize(1366, 900));
    // Every load goes through the same handler, so the blocked and unblocked loads differ only in what is aborted.
    context.route("**/*", route -> {
      if (block != null && CATEGORIES.get(block).test(route.request())) route.abort();
      else route.resume();
    });
    Page page = context.newPage();
    long[] bytes = {0};
    int[] counts = {0, 0}; // requests, blocked
    Map<String, long[]> by = new LinkedHashMap<>();
    for (String k : CATEGORIES.keySet()) by.put(k, new long[] {0, 0});
    Consumer<Request> finished = req -> {
      Sizes s;
      try { s = req.sizes(); } catch (PlaywrightException e) { return; }
      long n = s.requestHeadersSize + s.requestBodySize + s.responseHeadersSize + s.responseBodySize;
      counts[0]++;
      bytes[0] += n;
      for (var e : CATEGORIES.entrySet()) if (e.getValue().test(req)) { by.get(e.getKey())[0]++; by.get(e.getKey())[1] += n; }
    };
    page.onRequestFinished(finished);
    page.onRequestFailed(req -> counts[1]++);
    Response answer = page.navigate(url, new Page.NavigateOptions().setWaitUntil(WaitUntilState.DOMCONTENTLOADED).setTimeout(60000));
    // DOM ready, then the same fixed 5 s for every load ('load' can wait forever on a blocked video).
    page.waitForTimeout(5000);
    String shot = Base64.getEncoder().encodeToString(page.screenshot());
    String title = page.title();
    page.offRequestFinished(finished);
    context.close();
    JsonObject byJson = new JsonObject();
    for (var e : by.entrySet()) {
      JsonObject c = new JsonObject();
      c.addProperty("requests", e.getValue()[0]);
      c.addProperty("bytes", e.getValue()[1]);
      byJson.add(e.getKey(), c);
    }
    return new Loaded(answer == null ? null : answer.status(), title, shot, counts[0], bytes[0], counts[1], byJson);
  }

  public static void main(String[] args) throws Exception {
    HttpResponse<String> res = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("https://starter.cdpfleet.com/chrome/session"))
        .header("x-api-key", KEY).header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString("{\"headless\": \"new\"}")).build(), HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() != 200) throw new RuntimeException("launch: " + res.statusCode() + " " + res.body());
    String wsUrl = JsonParser.parseString(res.body()).getAsJsonObject().get("wsUrl").getAsString();

    try (Playwright playwright = Playwright.create()) {
      Browser browser = playwright.chromium().connect(wsUrl, new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", KEY)));
      try {
        Page scratch = browser.newContext().newPage(); // where the screenshots are compared
        JsonArray pages = new JsonArray();
        for (String[] p : PAGES) {
          Loaded full = load(browser, p[1], null);
          Loaded again = load(browser, p[1], null);
          JsonObject out = new JsonObject();
          out.addProperty("kind", p[0]);
          out.addProperty("url", p[1]);
          out.addProperty("status", full.status());
          out.addProperty("title", full.title());
          out.addProperty("requests", full.requests());
          out.addProperty("bytes", full.bytes());
          out.add("by_category", full.by());
          JsonObject ag = new JsonObject();
          ag.addProperty("bytes", again.bytes());
          ag.addProperty("diff", round(((Number) scratch.evaluate(DIFF, List.of(full.shot(), again.shot()))).doubleValue(), 4));
          out.add("again", ag);
          JsonObject blocked = new JsonObject();
          for (String k : CATEGORIES.keySet()) {
            Loaded v = load(browser, p[1], k);
            double d = round(((Number) scratch.evaluate(DIFF, List.of(full.shot(), v.shot()))).doubleValue(), 4);
            JsonObject b = new JsonObject();
            b.addProperty("requests", v.requests());
            b.addProperty("failed", v.blocked());
            b.addProperty("bytes", v.bytes());
            b.addProperty("saved_bytes", full.bytes() - v.bytes());
            b.addProperty("saved_ratio", round(1 - (double) v.bytes() / full.bytes(), 3));
            b.addProperty("diff", d);
            b.addProperty("verdict", verdict(d));
            blocked.add(k, b);
          }
          out.add("blocked", blocked);
          pages.add(out);
        }
        JsonObject result = new JsonObject();
        result.addProperty("measured_at", LocalDate.now(ZoneOffset.UTC).toString());
        result.addProperty("browser", "chrome " + browser.version());
        result.addProperty("viewport", "1366x900");
        result.add("pages", pages);
        System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create().toJson(result));
      } finally {
        browser.close();
      }
    }
  }
}
