// Maven: com.google.code.gson:gson:2.11.0 (and Java 21's HttpClient)
// env: CDPFLEET_API_KEY (a shared plan), COMMUNITY_API_KEY (the free Community plan),
//      CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
import com.google.gson.*;
import java.net.URI;
import java.net.http.*;
import java.time.LocalDate;
import java.util.*;

public class Main {
  static final String STARTER = "https://starter.cdpfleet.com";
  static final String API = "https://cdpfleet.com";
  static final String PROXY = System.getenv("PROXY_URL");
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final Gson GSON = new GsonBuilder().serializeNulls().setPrettyPrinting().disableHtmlEscaping().create();
  static final long T0 = System.currentTimeMillis();

  static double at() { return Math.round((System.currentTimeMillis() - T0) / 100.0) / 10.0; }

  // One launch request; the answer is all we look at (nobody connects, so the session is ended right after).
  static JsonObject launch(String key, boolean withProxy) throws Exception {
    JsonObject body = new JsonObject();
    body.addProperty("headless", true);
    body.addProperty("record", false);
    if (withProxy) body.addProperty("proxy", PROXY);
    HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create(STARTER + "/chromium/session"))
        .header("x-api-key", key).header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(), HttpResponse.BodyHandlers.ofString());
    JsonObject j;
    try { j = JsonParser.parseString(res.body()).getAsJsonObject(); } catch (Exception e) { j = new JsonObject(); }
    JsonObject a = new JsonObject();
    a.addProperty("status", res.statusCode());
    a.add("error", j.has("error") ? j.get("error") : JsonNull.INSTANCE);
    a.addProperty("retry_after", res.headers().firstValue("retry-after").orElse(null));
    a.add("in_use", j.has("in_use") ? j.get("in_use") : JsonNull.INSTANCE);
    a.add("session_id", j.has("sessionId") ? j.get("sessionId") : JsonNull.INSTANCE);
    return a;
  }

  static HttpResponse<String> call(String method, String key, String path) throws Exception {
    return HTTP.send(HttpRequest.newBuilder(URI.create(API + path)).header("x-api-key", key)
        .method(method, HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
  }

  static void end(String key, String id) throws Exception { call("DELETE", key, "/v1/me/threads/" + id); }

  static int threadsLeft(String key) throws Exception {
    return JsonParser.parseString(call("GET", key, "/v1/me/threads").body()).getAsJsonObject().getAsJsonArray("threads").size();
  }

  static String str(JsonObject a, String k) { return a.get(k).isJsonNull() ? "" : a.get(k).getAsString(); }

  // What a client should do with each answer.
  static String meaning(JsonObject a) {
    int s = a.get("status").getAsInt();
    String e = str(a, "error");
    if (s == 200) return "launched";
    if (s == 503 && e.endsWith("capacity_full")) return "the fleet is full: wait Retry-After and try again";
    if (s == 429 && e.equals("threads_exceeded")) return "your own plan is at its thread cap: end a session or wait for one";
    if (s == 429 && e.equals("rate_limited")) return "too many launches a second: slow down";
    return "other";
  }

  static JsonObject describe(JsonObject a) {
    JsonObject d = new JsonObject();
    d.add("status", a.get("status"));
    d.add("error", a.get("error"));
    d.add("retry_after", a.get("retry_after"));
    d.addProperty("meaning", meaning(a));
    return d;
  }

  // 1. A shared plan: launch, and on a full fleet wait as Retry-After says, at most 4 tries.
  static JsonObject sharedPlan() throws Exception {
    String key = System.getenv("CDPFLEET_API_KEY");
    JsonArray attempts = new JsonArray();
    JsonObject last = null;
    for (int i = 0; i < 4; i++) {
      last = launch(key, true);
      JsonObject d = describe(last);
      d.addProperty("at_s", at());
      attempts.add(d);
      if (last.get("status").getAsInt() == 200) { end(key, str(last, "session_id")); break; }
      if (!(last.get("status").getAsInt() == 503 && !str(last, "retry_after").isEmpty())) break;
      if (i < 3) Thread.sleep((long) (Double.parseDouble(str(last, "retry_after")) * 1000));
    }
    JsonObject out = new JsonObject();
    out.add("attempts", attempts);
    out.addProperty("got_session", last.get("status").getAsInt() == 200);
    out.addProperty("threads_left", threadsLeft(key));
    return out;
  }

  // 2. The free Community plan, on the Community proxy (no proxy given): one launch.
  static JsonObject communityPlan() throws Exception {
    String key = System.getenv("COMMUNITY_API_KEY");
    JsonObject a = launch(key, false);
    if (a.get("status").getAsInt() == 200) end(key, str(a, "session_id"));
    JsonObject d = describe(a);
    d.addProperty("threads_left", threadsLeft(key));
    return d;
  }

  // 3. A dedicated plan: fill its own threads, then ask for one more.
  static JsonObject dedicatedPlan() throws Exception {
    String key = System.getenv("CDPFLEET_DEDICATED_API_KEY");
    int threads = JsonParser.parseString(call("GET", key, "/v1/me").body()).getAsJsonObject()
        .getAsJsonObject("subscription").get("threads").getAsInt();
    List<String> held = new ArrayList<>();
    try {
      while (held.size() < threads) {
        JsonObject a = launch(key, true);
        int s = a.get("status").getAsInt();
        if (s == 200) held.add(str(a, "session_id"));
        else if (s == 429 && str(a, "error").equals("rate_limited")) Thread.sleep((long) (Double.parseDouble(str(a, "retry_after").isEmpty() ? "1" : str(a, "retry_after")) * 1000));
        else throw new RuntimeException("hold " + s + " " + str(a, "error"));
        Thread.sleep(300);
      }
      JsonObject over = launch(key, true);
      if (over.get("status").getAsInt() == 200) held.add(str(over, "session_id"));
      JsonObject d = describe(over);
      d.add("in_use", over.get("in_use"));
      JsonObject out = new JsonObject();
      out.addProperty("threads", threads);
      out.addProperty("held", Math.min(held.size(), threads));
      out.add("over_cap", d);
      return out;
    } finally {
      for (String id : held) end(key, id);
    }
  }

  public static void main(String[] args) throws Exception {
    JsonObject out = new JsonObject();
    out.addProperty("language", "java");
    out.add("shared", sharedPlan());
    out.add("community", communityPlan());
    JsonObject ded = dedicatedPlan();
    Thread.sleep(3000);
    ded.addProperty("threads_left", threadsLeft(System.getenv("CDPFLEET_DEDICATED_API_KEY")));
    out.add("dedicated", ded);
    out.addProperty("measured_at", LocalDate.now().toString());
    System.out.println(GSON.toJson(out));
  }
}
