// Maven: com.microsoft.playwright:playwright:1.60.0, com.google.code.gson:gson:2.11.0
// Run with PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1.
// env: CDPFLEET_API_KEY
// Playwright's own protocol needs the client and the server on the same Playwright version. This program asks every
// browser which versions it serves, launches with and without `playwright_client`, connects with the installed client
// (1.60) and records what each connect gets: a page, or the 428 playwright_version_mismatch.
import com.google.gson.*;
import com.microsoft.playwright.*;
import java.net.URI;
import java.net.http.*;
import java.time.Instant;
import java.util.*;
import java.util.regex.*;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final String STARTER = "https://starter.cdpfleet.com";
  static final String API = "https://cdpfleet.com";
  // The Maven dependency above is Playwright 1.60: what `playwright_client` should say.
  static final String CLIENT = "1.60";
  static final String[] ENGINES = {"chrome", "edge", "brave", "opera", "whale", "yandex", "chromium", "patchright", "rebrowser", "camoufox", "firefox", "webkit"};
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final Gson GSON = new GsonBuilder().serializeNulls().setPrettyPrinting().disableHtmlEscaping().create();

  record Launch(int status, JsonObject body) {}

  static Launch launch(String engine, JsonObject body) throws Exception {
    HttpResponse<String> r = HTTP.send(HttpRequest.newBuilder(URI.create(STARTER + "/" + engine + "/session"))
        .header("x-api-key", KEY).header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(), HttpResponse.BodyHandlers.ofString());
    return new Launch(r.statusCode(), JsonParser.parseString(r.body()).getAsJsonObject());
  }

  static void end(String id) throws Exception {
    HTTP.send(HttpRequest.newBuilder(URI.create(API + "/v1/me/threads/" + id)).header("x-api-key", KEY).DELETE().build(), HttpResponse.BodyHandlers.discarding());
  }

  static JsonElement get(JsonObject o, String k) { return o.has(k) ? o.get(k) : JsonNull.INSTANCE; }

  static JsonObject sent(String k, Object v) {
    JsonObject o = new JsonObject();
    if (v instanceof Boolean b) o.addProperty(k, b); else if (v != null) o.addProperty(k, (String) v);
    return o;
  }

  // 2. Launch, connect with the installed client, load a page, end the session.
  static JsonObject attempt(Playwright pw, String label, String engine, JsonObject body) throws Exception {
    Launch r = launch(engine, body);
    JsonObject out = new JsonObject();
    out.addProperty("label", label);
    out.addProperty("engine", engine);
    out.add("sent", body);
    out.addProperty("launch_status", r.status());
    out.add("error", get(r.body(), "error"));
    out.add("playwright_version", get(r.body(), "playwright_version"));
    out.add("connect", JsonNull.INSTANCE);
    if (r.status() != 200) {
      out.add("supported", get(r.body(), "supported"));
      Thread.sleep(700);
      return out;
    }
    boolean cdp = body.has("cdp");
    String via = cdp ? "cdp" : "playwright";
    BrowserType kind = engine.equals("firefox") || engine.equals("camoufox") ? pw.firefox() : pw.chromium();
    JsonObject c = new JsonObject();
    try {
      Browser browser = cdp
          ? pw.chromium().connectOverCDP(r.body().get("cdpUrl").getAsString(), new BrowserType.ConnectOverCDPOptions().setHeaders(Map.of("x-api-key", KEY)))
          : kind.connect(r.body().get("wsUrl").getAsString(), new BrowserType.ConnectOptions().setHeaders(Map.of("x-api-key", KEY)).setTimeout(60000));
      Page page = browser.newPage();
      page.navigate("https://example.com/", new Page.NavigateOptions().setTimeout(45000));
      c.addProperty("ok", true);
      c.addProperty("via", via);
      c.addProperty("title", page.title());
      browser.close();
    } catch (PlaywrightException e) {
      // Java's message is "Error {", then "message='…'" on the next line: keep the line with the WebSocket error.
      String m = Arrays.stream(e.getMessage().split("\n")).filter(l -> l.contains("WebSocket error")).findFirst()
          .orElse(e.getMessage().split("\n")[0]).replaceFirst("^\\s*message='", "");
      Matcher code = Pattern.compile("\\b(4\\d\\d)\\b").matcher(m);
      Matcher err = Pattern.compile("playwright_version_mismatch|unsupported_playwright_version").matcher(m);
      c.addProperty("ok", false);
      c.addProperty("via", via);
      if (code.find()) c.addProperty("status", Integer.parseInt(code.group(1))); else c.add("status", JsonNull.INSTANCE);
      if (err.find()) c.addProperty("error", err.group()); else c.add("error", JsonNull.INSTANCE);
      m = m.replaceFirst("wss://\\S+ ", "");
      c.addProperty("message", m.substring(0, Math.min(300, m.length())));
    }
    out.add("connect", c);
    end(r.body().get("sessionId").getAsString());
    Thread.sleep(700);
    return out;
  }

  public static void main(String[] args) throws Exception {
    // 1. Which versions each browser serves: a version none of them has (1.52) is refused before a browser starts,
    //    and the refusal lists the versions that browser does have.
    JsonArray engines = new JsonArray();
    for (String e : ENGINES) {
      Launch r = launch(e, sent("playwright_client", "1.52"));
      if (r.body().has("sessionId")) end(r.body().get("sessionId").getAsString());
      JsonObject row = new JsonObject();
      row.addProperty("engine", e);
      row.addProperty("status", r.status());
      row.add("error", get(r.body(), "error"));
      row.add("supported", r.body().has("supported") ? r.body().get("supported") : new JsonArray());
      engines.add(row);
      Thread.sleep(700);
    }
    JsonArray attempts = new JsonArray();
    String label = "playwright_client " + CLIENT + " (the installed client)";
    try (Playwright pw = Playwright.create()) {
      attempts.add(attempt(pw, "no playwright_client", "firefox", new JsonObject()));
      attempts.add(attempt(pw, "playwright_client 1.64", "firefox", sent("playwright_client", "1.64")));
      attempts.add(attempt(pw, label, "firefox", sent("playwright_client", CLIENT)));
      attempts.add(attempt(pw, "no playwright_client", "rebrowser", new JsonObject()));
      attempts.add(attempt(pw, label, "rebrowser", sent("playwright_client", CLIENT)));
      // CDP isn't Playwright's own protocol: any client version connects over CDP (Chromium browsers that offer it).
      attempts.add(attempt(pw, "cdp: true, connect over CDP", "chrome", sent("cdp", true)));
    }
    JsonObject out = new JsonObject();
    out.addProperty("measured_at", Instant.now().toString());
    out.addProperty("language", "java");
    out.addProperty("client", CLIENT);
    out.add("engines", engines);
    out.add("attempts", attempts);
    System.out.println(GSON.toJson(out));
  }
}
