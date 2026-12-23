// Maven: com.google.code.gson:gson:2.11.0 (Java 17+). env: CDPFLEET_DEDICATED_API_KEY (Best coverage comes with dedicated plans of 2+ threads)
// The same marketplace search watched by two monitors, one after the other:
//   1. a plain monitor: each check reads the page with a plain browser of the Functions service;
//   2. a monitor with Best coverage ("browser": "best"): each check reaches the page through real browser setups on
//      residential IPs first, and says in last_coverage which setup got through, on which attempt.
// A new monitor checks right away; the program waits for that first check, prints it, and deletes the monitor.
import com.google.gson.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.time.Instant;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_DEDICATED_API_KEY");
  static final String API = "https://cdpfleet.com";
  static final String URL = "https://www.etsy.com/search?q=desk%20lamp";
  static final HttpClient HTTP = HttpClient.newHttpClient();

  static JsonObject call(String method, String path, JsonObject body) throws Exception {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(API + path)).timeout(Duration.ofSeconds(120)).header("x-api-key", KEY);
    if (body != null) b.header("content-type", "application/json");
    b.method(method, body != null ? HttpRequest.BodyPublishers.ofString(body.toString()) : HttpRequest.BodyPublishers.noBody());
    HttpResponse<String> r = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    if (r.statusCode() >= 400) throw new RuntimeException(method + " " + path + ": " + r.statusCode() + " " + r.body());
    return JsonParser.parseString(r.body()).getAsJsonObject();
  }

  // Create a monitor, wait for its first check (every 10 s, up to 20 minutes), delete it. → what the check said
  static JsonObject firstCheck(JsonObject body) throws Exception {
    long started = System.currentTimeMillis();
    String id = call("POST", "/v1/monitors", body).get("monitor_id").getAsString();
    try {
      JsonObject m = call("GET", "/v1/monitors/" + id, null);
      while (m.get("checks").getAsInt() == 0 && System.currentTimeMillis() - started < 20 * 60000) {
        Thread.sleep(10000);
        m = call("GET", "/v1/monitors/" + id, null);
      }
      JsonObject seen = new JsonObject();
      seen.add("status", m.get("last_status"));
      seen.add("error", m.get("last_error"));
      seen.addProperty("seconds", Math.round((System.currentTimeMillis() - started) / 1000.0));
      if (m.has("last_coverage") && m.get("last_coverage").isJsonObject()) {
        JsonObject c = m.getAsJsonObject("last_coverage");
        JsonObject cov = new JsonObject();
        for (String k : new String[] { "recipe", "name", "attempt", "tried_first", "learned" }) cov.add(k, c.get(k));
        JsonArray attempts = new JsonArray();
        for (JsonElement a : c.getAsJsonArray("attempts")) {
          JsonObject x = new JsonObject();
          x.add("recipe", a.getAsJsonObject().get("recipe"));
          x.add("outcome", a.getAsJsonObject().get("outcome"));
          attempts.add(x);
        }
        cov.add("attempts", attempts);
        seen.add("coverage", cov);
      }
      return seen;
    } finally { call("DELETE", "/v1/monitors/" + id, null); }
  }

  public static void main(String[] args) throws Exception {
    long t0 = System.currentTimeMillis();
    JsonObject out = new JsonObject();
    out.addProperty("measured_at", Instant.now().toString());
    out.addProperty("language", "java");
    out.addProperty("url", URL);
    JsonObject watch = new JsonObject();
    watch.addProperty("url", URL);
    watch.addProperty("format", "text");
    watch.addProperty("every", "1h");
    out.add("plain", firstCheck(watch));
    JsonObject best = watch.deepCopy();
    best.addProperty("browser", "best");
    out.add("best", firstCheck(best));
    out.addProperty("total_s", Math.round((System.currentTimeMillis() - t0) / 1000.0));
    System.out.println(new GsonBuilder().setPrettyPrinting().serializeNulls().create().toJson(out));
  }
}
