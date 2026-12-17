// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1. env: CDPFLEET_API_KEY
// Four public pages, one after another: the Find the hidden API tool says which response holds a value; then the page
// is rendered in a cloud Chrome (time and bytes until that data arrived), and the public endpoint meant for the data
// is called directly with plain HTTP (time and bytes of one compressed answer).
import com.google.gson.*;
import com.microsoft.playwright.*;
import com.microsoft.playwright.options.*;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final String UA = "cdpfleet-cases/1.0 (https://cdpfleet.com/docs/cases)"; // Wikimedia asks API clients to say who they are
  // Java's HttpClient never decompresses, so the bytes it reads are the bytes that came over the network.
  static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(30)).build();

  // endpoint null: the article arrives as HTML. own: also try the page's own endpoint without the page.
  record Target(String kind, String url, String find, Pattern endpoint, Pattern path, Function<String, String> direct,
                Function<JsonElement, JsonElement> value, Function<JsonElement, JsonElement> values, boolean own) {}

  static JsonElement titles(JsonElement j) {
    JsonArray out = new JsonArray();
    for (JsonElement h : j.getAsJsonObject().getAsJsonArray("hits")) out.add(h.getAsJsonObject().get("title"));
    return out;
  }

  static String query(String url, String name) {
    for (String kv : URI.create(url).getRawQuery().split("&")) {
      String[] p = kv.split("=", 2);
      if (p[0].equals(name)) return URLDecoder.decode(p[1], StandardCharsets.UTF_8);
    }
    return null;
  }

  static final List<Target> PAGES = List.of(
      new Target("infinite-scroll sandbox", "https://quotes.toscrape.com/scroll", "Einstein",
          Pattern.compile("quotes\\.toscrape\\.com/api/quotes\\?page=1"), Pattern.compile("\\.author\\.name$"),
          seen -> "https://quotes.toscrape.com/api/quotes?page=1",
          j -> j.getAsJsonObject().getAsJsonArray("quotes").get(0).getAsJsonObject().getAsJsonObject("author").get("name"), null, false),
      // The page asks Algolia with a search key it ships; Hacker News Search publishes its own API for this.
      new Target("site search", "https://hn.algolia.com/?q=playwright", "playwright",
          Pattern.compile("algolia(net)?\\.(com|net)/1/indexes/[^/]+/query"), Pattern.compile("^\\$\\.hits\\[0\\]\\.title$"),
          seen -> "https://hn.algolia.com/api/v1/search?query=playwright",
          j -> j.getAsJsonObject().getAsJsonArray("hits").get(0).getAsJsonObject().get("title"), Main::titles, false),
      new Target("stats dashboard", "https://pageviews.wmcloud.org/?project=en.wikipedia.org&pages=Web_scraping&range=latest-30", "Web scraping",
          Pattern.compile("pageviews\\.wmcloud\\.org/api/metrics/pageviews/"), Pattern.compile("^\\$\\.pages\\[0\\]\\.title$"),
          // The same days from the Wikimedia REST API, which is documented for direct use.
          seen -> "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/Web_scraping/daily/"
              + query(seen, "start").replace("-", "") + "/" + query(seen, "end").replace("-", ""),
          j -> {
            JsonObject o = j.getAsJsonObject();
            if (o.has("pages")) return o.getAsJsonArray("pages").get(0).getAsJsonObject().get("total");
            long sum = 0;
            for (JsonElement i : o.getAsJsonArray("items")) sum += i.getAsJsonObject().get("views").getAsLong();
            return new JsonPrimitive(sum);
          }, null, true),
      new Target("encyclopedia article", "https://en.wikipedia.org/wiki/Web_scraping", "Web scraping", null, null,
          seen -> "https://en.wikipedia.org/api/rest_v1/page/summary/Web_scraping",
          j -> j.getAsJsonObject().get("title"), null, false));

  static long ms(long t0) { return (System.nanoTime() - t0) / 1_000_000; }

  // One Toolbox run: POST /v1/tools/hidden-api, waiting up to 55 s for the answer.
  static JsonObject findHiddenApi(Target t) throws Exception {
    long t0 = System.nanoTime();
    JsonObject body = new JsonObject();
    body.addProperty("url", t.url());
    body.addProperty("find", t.find());
    body.addProperty("wait_for", 4000); // 4 s after the load: search boxes ask late
    HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create("https://cdpfleet.com/v1/tools/hidden-api"))
        .header("x-api-key", KEY).header("content-type", "application/json").timeout(Duration.ofSeconds(90))
        .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(), HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() != 200) throw new RuntimeException("hidden-api " + res.statusCode() + " " + res.body());
    JsonObject run = JsonParser.parseString(res.body()).getAsJsonObject();
    JsonObject r = run.has("result") && run.get("result").isJsonObject() ? run.getAsJsonObject("result") : null;
    if (r == null || r.has("error") || !r.has("requests")) throw new RuntimeException("hidden-api run " + run.get("run_id") + ": " + r);
    JsonArray found = r.has("found") && r.get("found").isJsonArray() ? r.getAsJsonArray("found") : new JsonArray();
    // Where the value is: the path we read below if the tool lists it (a value can be in several fields).
    JsonObject hit = null;
    if (t.endpoint() != null) {
      for (JsonElement f : found) {
        JsonObject fo = f.getAsJsonObject();
        if (!"request".equals(fo.get("source").getAsString()) || !t.endpoint().matcher(fo.get("url").getAsString()).find()) continue;
        if (hit == null) hit = fo;
        if (t.path().matcher(fo.get("path").getAsString()).find()) { hit = fo; break; }
      }
    }
    JsonObject out = new JsonObject();
    out.addProperty("ms", ms(t0));
    out.add("status", r.get("http_status"));
    out.add("json_requests", r.get("json_requests"));
    out.addProperty("embedded", r.getAsJsonArray("embedded").size());
    out.addProperty("found", found.size());
    out.add("endpoint", JsonNull.INSTANCE);
    out.add("endpoint_url", JsonNull.INSTANCE);
    out.add("path", JsonNull.INSTANCE);
    out.add("endpoint_bytes", JsonNull.INSTANCE);
    out.add("page_value", JsonNull.INSTANCE);
    out.add("page_values", JsonNull.INSTANCE);
    if (hit != null) {
      String u = hit.get("url").getAsString();
      out.addProperty("endpoint", u.split("\\?", 2)[0]);
      out.addProperty("endpoint_url", u);
      out.add("path", hit.get("path"));
      for (JsonElement q : r.getAsJsonArray("requests")) {
        JsonObject qo = q.getAsJsonObject();
        if (!u.equals(qo.get("url").getAsString())) continue;
        out.add("endpoint_bytes", qo.get("bytes"));
        out.add("page_value", t.value().apply(qo.get("json")));
        if (t.values() != null) out.add("page_values", t.values().apply(qo.get("json")));
        break;
      }
    }
    return out;
  }

  // The page in a fresh context: time until the data response finished (the HTML for the article) and the load event,
  // and the response bodies downloaded until both happened, as sent over the network (compressed).
  static JsonObject render(Browser browser, Target t) {
    BrowserContext context = browser.newContext();
    Page tab = context.newPage();
    long[] seen = {0, 0, -1}; // body bytes, requests, data ms
    long t0 = System.nanoTime();
    tab.onRequestFinished(req -> {
      boolean isData = t.endpoint() != null ? t.endpoint().matcher(req.url()).find() : req.resourceType().equals("document");
      if (isData && seen[2] < 0) seen[2] = ms(t0);
      try {
        Sizes s = req.sizes();
        seen[0] += s.responseBodySize;
        seen[1]++;
      } catch (PlaywrightException e) { /* gone already */ }
    });
    tab.navigate(t.url(), new Page.NavigateOptions().setWaitUntil(WaitUntilState.LOAD).setTimeout(45000));
    long loadMs = ms(t0);
    long deadline = System.nanoTime() + 20_000_000_000L;
    while (seen[2] < 0 && System.nanoTime() < deadline) tab.waitForTimeout(100); // events arrive while Playwright waits
    long doneMs = ms(t0);
    tab.waitForTimeout(500); // let the last sizes() calls land
    JsonObject out = new JsonObject();
    out.addProperty("load_ms", loadMs);
    if (seen[2] < 0) out.add("data_ms", JsonNull.INSTANCE); else out.addProperty("data_ms", seen[2]);
    out.addProperty("done_ms", doneMs);
    out.addProperty("requests", seen[1]);
    out.addProperty("body_bytes", seen[0]);
    context.close();
    return out;
  }

  record Got(int status, long ms, int bytes, String encoding, String body) {}

  // Plain HTTPS GET, gzip asked for.
  static Got get(String url) throws Exception {
    long t0 = System.nanoTime();
    HttpResponse<byte[]> res = HTTP.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30))
        .header("user-agent", UA).header("accept-encoding", "gzip").header("accept", "application/json").GET().build(),
        HttpResponse.BodyHandlers.ofByteArray());
    long took = ms(t0);
    byte[] raw = res.body();
    String enc = res.headers().firstValue("content-encoding").orElse("none");
    byte[] body = enc.equals("gzip") ? new GZIPInputStream(new ByteArrayInputStream(raw)).readAllBytes() : raw;
    return new Got(res.statusCode(), took, raw.length, enc, new String(body, StandardCharsets.UTF_8));
  }

  public static void main(String[] args) throws Exception {
    HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create("https://starter.cdpfleet.com/chrome/session"))
        .header("x-api-key", KEY).header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString("{\"headless\": \"new\"}")).build(), HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() != 200) throw new RuntimeException("launch: " + res.statusCode() + " " + res.body());
    String wsUrl = JsonParser.parseString(res.body()).getAsJsonObject().get("wsUrl").getAsString();

    try (Playwright playwright = Playwright.create()) {
      Browser browser = playwright.chromium().connect(wsUrl, new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", KEY)));
      try {
        JsonArray pages = new JsonArray();
        for (Target t : PAGES) {
          JsonObject tool = findHiddenApi(t);
          JsonObject rendered = render(browser, t);
          String seen = tool.get("endpoint_url").isJsonNull() ? null : tool.get("endpoint_url").getAsString();
          String directUrl = t.direct().apply(seen);
          Got d = get(directUrl);
          JsonElement j = JsonParser.parseString(d.body());
          JsonObject direct = new JsonObject();
          direct.addProperty("url", directUrl);
          direct.addProperty("status", d.status());
          direct.addProperty("ms", d.ms());
          direct.addProperty("bytes", d.bytes());
          direct.addProperty("encoding", d.encoding());
          direct.add("value", t.value().apply(j));
          direct.add("values", t.values() != null ? t.values().apply(j) : JsonNull.INSTANCE);
          JsonObject out = new JsonObject();
          out.addProperty("kind", t.kind());
          out.addProperty("url", t.url());
          out.addProperty("find", t.find());
          out.add("tool", tool);
          out.add("rendered", rendered);
          out.add("direct", direct);
          if (t.own()) {
            Got o = get(seen);
            JsonObject own = new JsonObject();
            own.addProperty("status", o.status());
            JsonElement error = JsonNull.INSTANCE;
            try {
              JsonObject e = JsonParser.parseString(o.body()).getAsJsonObject();
              if (e.has("error") && e.get("error").isJsonObject()) error = e.getAsJsonObject("error").get("code");
            } catch (JsonParseException | IllegalStateException e) { /* not JSON */ }
            own.add("error", error);
            out.add("own_endpoint", own);
          } else {
            // Published without the endpoint's query (Hacker News Search's carries the site's search key), except the
            // dashboard's, which the direct call is built from.
            tool.remove("endpoint_url");
          }
          pages.add(out);
        }
        JsonObject result = new JsonObject();
        result.addProperty("measured_at", LocalDate.now(ZoneOffset.UTC).toString());
        result.addProperty("browser", "chrome " + browser.version());
        result.add("pages", pages);
        System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().serializeNulls().create().toJson(result));
      } finally {
        browser.close();
      }
    }
  }
}
