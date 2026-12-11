// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1. env: CDPFLEET_DEDICATED_API_KEY
// The three snippets a newcomer copies in their first hour, as published, timed:
//   1. /docs/start "From code": launch a browser, connect, open a page, print its title, close.
//   2. /docs/functions/screenshot: a full-page screenshot through the Functions API.
//   3. /docs/functions/scrape: a page as Markdown + links, with two CSS selectors extracted to JSON.
// The only change from the published code: the key comes from CDPFLEET_DEDICATED_API_KEY (our measuring
// account) instead of CDPFLEET_API_KEY, and each call is timed.
import com.google.gson.*;
import com.microsoft.playwright.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

public class Main {
  static long ms(long t0) { return Math.round((System.nanoTime() - t0) / 1e6); }

  public static void main(String[] args) throws Exception {
    String key = System.getenv("CDPFLEET_DEDICATED_API_KEY");
    HttpClient http = HttpClient.newHttpClient();
    Map<String, Object> t = new LinkedHashMap<>();
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("measured_at", Instant.now().toString());
    out.put("language", "java");

    // 1. /docs/start — launch, connect, open, title, close
    long t0 = System.nanoTime();
    String body = """
        {
          "headless": "new"
        }
        """;
    HttpResponse<String> res = http.send(
        HttpRequest.newBuilder(URI.create("https://starter.cdpfleet.com/chromium/session"))
            .header("x-api-key", key)
            .header("content-type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body))
            .build(),
        HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() != 200) {
      throw new RuntimeException("launch failed: " + res.statusCode() + " " + res.body());
    }
    String wsUrl = JsonParser.parseString(res.body()).getAsJsonObject().get("wsUrl").getAsString();
    long launch = ms(t0), connect, goto_, close;

    try (Playwright playwright = Playwright.create()) {
      t0 = System.nanoTime();
      Browser browser = playwright.chromium().connect(wsUrl,
          new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", key)));
      connect = ms(t0);
      t0 = System.nanoTime();
      Page page = browser.newPage();
      page.navigate("https://example.com");
      goto_ = ms(t0);
      out.put("title", page.title());
      t0 = System.nanoTime();
      browser.close(); // ends the session and stops billing
      close = ms(t0);
    }
    t.put("launch_ms", launch);
    t.put("connect_ms", connect);
    t.put("goto_ms", goto_);
    t.put("close_ms", close);
    long firstPage = launch + connect + goto_ + close;
    t.put("first_page_ms", firstPage);

    // 2. /docs/functions/screenshot
    t0 = System.nanoTime();
    String shotBody = """
        {"url": "https://example.com/", "country": "de", "full_page": true}
        """;
    HttpResponse<byte[]> shot = http.send(
        HttpRequest.newBuilder(URI.create("https://cdpfleet.com/v1/functions/screenshot"))
            .timeout(Duration.ofSeconds(30))
            .header("x-api-key", key)
            .header("content-type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(shotBody))
            .build(),
        HttpResponse.BodyHandlers.ofByteArray());
    if (shot.statusCode() != 200) throw new RuntimeException(shot.statusCode() + " " + new String(shot.body()));
    long shotMs = ms(t0);
    t.put("screenshot_ms", shotMs);
    byte[] png = shot.body();
    Map<String, Object> s = new LinkedHashMap<>();
    s.put("status", shot.statusCode());
    s.put("content_type", shot.headers().firstValue("content-type").orElse(null));
    s.put("bytes", png.length);
    s.put("png", png.length > 4 && new String(png, 1, 3).equals("PNG"));
    out.put("screenshot", s);

    // 3. /docs/functions/scrape
    t0 = System.nanoTime();
    String scrapeBody = """
        {
          "url": "https://books.toscrape.com/",
          "formats": ["markdown", "links"],
          "extract": {
            "title": "h1",
            "prices": {"selector": ".price_color", "all": true}
          }
        }
        """;
    HttpResponse<String> scrape = http.send(
        HttpRequest.newBuilder(URI.create("https://cdpfleet.com/v1/functions/scrape"))
            .timeout(Duration.ofSeconds(30))
            .header("x-api-key", key)
            .header("content-type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(scrapeBody))
            .build(),
        HttpResponse.BodyHandlers.ofString());
    if (scrape.statusCode() != 200) throw new RuntimeException(scrape.statusCode() + " " + scrape.body());
    long scrapeMs = ms(t0);
    t.put("scrape_ms", scrapeMs);
    JsonObject data = JsonParser.parseString(scrape.body()).getAsJsonObject();
    JsonObject extract = data.has("extract") ? data.getAsJsonObject("extract") : new JsonObject();
    JsonArray prices = extract.has("prices") ? extract.getAsJsonArray("prices") : new JsonArray();
    Map<String, Object> sc = new LinkedHashMap<>();
    sc.put("status", scrape.statusCode());
    sc.put("title", extract.has("title") ? extract.get("title").getAsString() : null);
    sc.put("prices", prices.size());
    sc.put("first_price", prices.size() > 0 ? prices.get(0).getAsString() : null);
    sc.put("markdown_chars", data.has("markdown") ? data.get("markdown").getAsString().length() : 0);
    sc.put("links", data.has("links") ? data.getAsJsonArray("links").size() : 0);
    out.put("scrape", sc);

    t.put("total_ms", firstPage + shotMs + scrapeMs);
    out.put("timings", t);
    System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create().toJson(out));
  }
}
