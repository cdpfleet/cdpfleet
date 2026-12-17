// Maven: com.google.code.gson:gson:2.11.0 (and Java 21's HttpClient)
// env: CDPFLEET_API_KEY
import com.google.gson.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

public class Main {
  static final String API = "https://cdpfleet.com";
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final List<String> COUNTRIES = List.of("de", "jp", "br", "in", "tr");
  // kind, tool, url, selector (null: none)
  static final String[][] PAGES = {
    {"subscription plans", "price", "https://help.netflix.com/en/node/24926", "h3 + ul > li"},
    {"international retailer", "price", "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition", null},
    {"software pricing", "price", "https://www.jetbrains.com/idea/buy/", "[data-test=\"product-price\"]"},
    {"streaming plans (one country)", "access", "https://www.hulu.com/welcome", null},
  };
  static final String LIVE_PAGE = "software pricing";
  static final String LIVE_COUNTRY = "jp"; // the result row reproduced in a live tab
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final Gson GSON = new GsonBuilder().serializeNulls().setPrettyPrinting().disableHtmlEscaping().create();

  record Res(int status, JsonObject json) {}

  static Res call(String method, String path, JsonObject body) throws Exception {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(API + path)).header("x-api-key", KEY).timeout(Duration.ofSeconds(120));
    if (body != null) b.header("content-type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(body.toString()));
    else b.method(method, HttpRequest.BodyPublishers.noBody());
    HttpResponse<String> res = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    JsonObject j;
    try { j = JsonParser.parseString(res.body()).getAsJsonObject(); } catch (Exception e) { j = new JsonObject(); }
    return new Res(res.statusCode(), j);
  }

  static String str(JsonObject o, String k) { return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsString() : null; }
  static JsonElement val(JsonObject o, String k) { return o.has(k) ? o.get(k) : JsonNull.INSTANCE; }

  // One country in one check, the way the tool page runs it: start it, then read it until it is done.
  static JsonObject checkOne(String[] page, String cc) throws Exception {
    JsonObject body = new JsonObject();
    body.addProperty("url", page[2]);
    JsonArray cs = new JsonArray();
    cs.add(cc);
    body.add("countries", cs);
    body.addProperty("max_wait", 60);
    body.addProperty("wait", 50);
    if (page[3] != null) body.addProperty("selector", page[3]);
    Res r = call("POST", "/v1/tools/" + page[1] + "-check", body);
    if (r.status() != 200 && r.status() != 202) {
      JsonObject row = new JsonObject();
      row.addProperty("country", cc);
      row.addProperty("state", "done");
      row.addProperty("error", str(r.json(), "error") != null ? str(r.json(), "error") : "http_" + r.status());
      row.add("message", val(r.json(), "message"));
      return row;
    }
    JsonObject j = r.json();
    while ("running".equals(str(j, "status"))) j = call("GET", "/v1/tools/checks/" + str(j, "check_id") + "?wait=50", null).json();
    JsonObject row = j.getAsJsonObject("results").getAsJsonObject(cc).deepCopy();
    row.remove("call_id"); // ids of our own calls, not part of what the country saw
    row.remove("screenshot_url"); // a link that needs no key: never publish it
    return row;
  }

  public static void main(String[] args) throws Exception {
    JsonArray pages = new JsonArray();
    JsonObject source = null;
    String sourceUrl = null, sourceSelector = null;
    for (String[] page : PAGES) { // one page, one country at a time: one browser on each site at any moment
      JsonObject results = new JsonObject();
      for (String cc : COUNTRIES) {
        JsonObject row = checkOne(page, cc);
        // A country's exit can be down for a minute (country_unavailable): wait and try again. A timeout is retried at once.
        for (int retry = 0; retry < 2 && str(row, "error") != null && row.get("http_status") == null; retry++) {
          if ("country_unavailable".equals(str(row, "error"))) Thread.sleep(30000);
          row = checkOne(page, cc);
        }
        results.add(cc, row);
      }
      JsonObject p = new JsonObject();
      p.addProperty("kind", page[0]);
      p.addProperty("tool", page[1]);
      p.addProperty("url", page[2]);
      p.addProperty("selector", page[3]);
      p.add("results", results);
      pages.add(p);
      if (page[0].equals(LIVE_PAGE)) { source = p; sourceUrl = page[2]; sourceSelector = page[3]; }
    }

    // The "Live tab" button under one result row: a remote tab on that row's final URL, in that country.
    JsonObject row = source.getAsJsonObject("results").getAsJsonObject(LIVE_COUNTRY);
    JsonObject live = new JsonObject();
    live.addProperty("page", LIVE_PAGE);
    live.addProperty("country", LIVE_COUNTRY);
    live.add("row_price", val(row, "price"));
    live.add("row_final_url", val(row, "final_url"));
    JsonObject ob = new JsonObject();
    ob.addProperty("url", str(row, "final_url") != null ? str(row, "final_url") : sourceUrl);
    ob.addProperty("country", LIVE_COUNTRY);
    ob.addProperty("max_duration", 180);
    ob.addProperty("idle_timeout", 120);
    Res open = call("POST", "/v1/functions/livetab", ob);
    live.addProperty("open_status", open.status());
    String liveUrl = str(open.json(), "live_url");
    live.addProperty("live_url_host", liveUrl != null ? URI.create(liveUrl).getHost() : null); // the link itself controls the tab: not printed
    String id = str(open.json(), "livetab_id");
    if (id != null) {
      JsonObject tab = new JsonObject();
      for (int i = 0; i < 20; i++) {
        tab = call("GET", "/v1/functions/livetab/" + id, null).json();
        if (str(tab, "title") != null && !str(tab, "title").isEmpty() && str(tab, "url") != null && !"about:blank".equals(str(tab, "url"))) break;
        Thread.sleep(3000);
      }
      JsonObject t = new JsonObject();
      t.add("status", val(tab, "status"));
      t.add("url", val(tab, "url"));
      t.add("title", val(tab, "title"));
      live.add("tab", t);
      live.addProperty("close_status", call("DELETE", "/v1/functions/livetab/" + id, null).status());
    }
    // The row's "Code" button: the same page in the same country as one scrape call, reading the same selector.
    JsonObject cb = new JsonObject();
    cb.addProperty("url", sourceUrl);
    cb.addProperty("country", LIVE_COUNTRY);
    JsonArray formats = new JsonArray();
    formats.add("screenshot");
    cb.add("formats", formats);
    JsonObject extract = new JsonObject();
    extract.addProperty("title", "title");
    extract.addProperty("price", sourceSelector);
    cb.add("extract", extract);
    cb.addProperty("max_wait", 60);
    Res code = call("POST", "/v1/functions/scrape", cb);
    JsonObject ex = code.json().has("extract") && code.json().get("extract").isJsonObject() ? code.json().getAsJsonObject("extract") : new JsonObject();
    JsonObject c = new JsonObject();
    c.addProperty("status", code.status());
    c.add("http_status", val(code.json(), "status"));
    c.add("final_url", val(code.json(), "url"));
    c.add("price_text", val(ex, "price"));
    c.add("title", val(ex, "title"));
    live.add("code", c);

    JsonObject out = new JsonObject();
    out.addProperty("measured_at", LocalDate.now().toString());
    out.add("countries", GSON.toJsonTree(COUNTRIES));
    out.add("pages", pages);
    out.add("live", live);
    System.out.println(GSON.toJson(out));
  }
}
