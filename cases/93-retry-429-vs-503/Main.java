// Maven: com.google.code.gson:gson:2.11.0 (and Java 21's HttpClient)
// env: CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
import com.google.gson.*;
import java.net.URI;
import java.net.http.*;
import java.time.LocalDate;
import java.util.*;

public class Main {
  static final String STARTER = "https://starter.cdpfleet.com";
  static final String API = "https://cdpfleet.com";
  static final String KEY = System.getenv("CDPFLEET_DEDICATED_API_KEY");
  static final String PROXY = System.getenv("PROXY_URL");
  static final HttpClient HTTP = HttpClient.newHttpClient();
  static final Gson GSON = new GsonBuilder().serializeNulls().setPrettyPrinting().disableHtmlEscaping().create();
  static final long T0 = System.currentTimeMillis();
  static final Random RANDOM = new Random();

  static double at() { return Math.round((System.currentTimeMillis() - T0) / 100.0) / 10.0; }

  // One launch request. Nobody connects in this case, so a launched session is ended by the caller.
  static JsonObject launchOnce(JsonObject extra, String key) throws Exception {
    JsonObject body = new JsonObject();
    body.addProperty("headless", true);
    body.addProperty("record", false);
    body.addProperty("proxy", PROXY);
    for (var e : extra.entrySet()) body.add(e.getKey(), e.getValue());
    HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create(STARTER + "/chromium/session"))
        .header("x-api-key", key).header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(), HttpResponse.BodyHandlers.ofString());
    JsonObject j;
    try { j = JsonParser.parseString(res.body()).getAsJsonObject(); } catch (Exception e) { j = new JsonObject(); }
    JsonObject a = new JsonObject();
    a.addProperty("status", res.statusCode());
    a.add("error", j.has("error") ? j.get("error") : JsonNull.INSTANCE);
    a.addProperty("retry_after", res.headers().firstValue("retry-after").orElse(null));
    a.add("session_id", j.has("sessionId") ? j.get("sessionId") : JsonNull.INSTANCE);
    return a;
  }

  // The retry client.
  //   429 (your own limit: threads, launch rate, quotas) -> wait exactly Retry-After, then try again.
  //   503 (the fleet is busy or full)                    -> wait Retry-After, doubling per try, plus up to 20 % jitter.
  //   anything else that isn't 200 (400, 401, 403, 402)  -> don't retry: the same request gets the same answer.
  //   Give up when the next wait would end past the deadline.
  static JsonObject launchWithRetry(JsonObject body, String key, double deadlineS) throws Exception {
    long start = System.currentTimeMillis();
    JsonArray attempts = new JsonArray();
    JsonObject result = new JsonObject();
    result.add("session_id", JsonNull.INSTANCE);
    result.add("attempts", attempts);
    for (int n = 1; ; n++) {
      JsonObject r = launchOnce(body, key);
      JsonObject a = new JsonObject();
      a.addProperty("at_s", at());
      a.add("status", r.get("status"));
      a.add("error", r.get("error"));
      a.add("retry_after", r.get("retry_after"));
      attempts.add(a);
      int status = r.get("status").getAsInt();
      if (status == 200) { result.add("session_id", r.get("session_id")); a.remove("decision"); return result; }
      double ra = r.get("retry_after").isJsonNull() ? 0 : Double.parseDouble(r.get("retry_after").getAsString());
      double wait;
      if (status == 429 && ra > 0) wait = ra;
      else if (status == 503) wait = Math.min((ra > 0 ? ra : 5) * Math.pow(2, n - 1), 60) * (1 + RANDOM.nextDouble() * 0.2);
      else { a.addProperty("decision", "give up: not retryable"); return result; }
      if ((System.currentTimeMillis() - start) / 1000.0 + wait > deadlineS) { a.addProperty("decision", "give up: deadline"); return result; }
      a.addProperty("decision", String.format(Locale.ROOT, "wait %.1f s", wait));
      Thread.sleep((long) (wait * 1000));
    }
  }

  static HttpResponse<String> call(String method, String path) throws Exception {
    return HTTP.send(HttpRequest.newBuilder(URI.create(API + path)).header("x-api-key", KEY)
        .method(method, HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
  }

  static void end(String id) throws Exception { call("DELETE", "/v1/me/threads/" + id); }

  static String sessionOf(JsonObject r) { return r.get("session_id").isJsonNull() ? null : r.get("session_id").getAsString(); }

  static JsonObject summary(JsonObject r) {
    JsonObject s = new JsonObject();
    s.add("attempts", r.get("attempts"));
    s.addProperty("got_session", sessionOf(r) != null);
    return s;
  }

  public static void main(String[] args) throws Exception {
    JsonObject out = new JsonObject();
    out.addProperty("language", "java");
    List<String> held = Collections.synchronizedList(new ArrayList<>());
    try {
      // 1. Use every thread of the plan.
      int threads = JsonParser.parseString(call("GET", "/v1/me").body()).getAsJsonObject()
          .getAsJsonObject("subscription").get("threads").getAsInt();
      out.addProperty("threads", threads);
      while (held.size() < threads) {
        JsonObject r = launchWithRetry(new JsonObject(), KEY, 30);
        if (sessionOf(r) == null) throw new RuntimeException("could not fill: " + r);
        held.add(sessionOf(r));
      }
      out.addProperty("filled", held.size());

      // 2. With every thread busy and nothing about to end, a short deadline makes the client give up.
      JsonObject shortTry = launchWithRetry(new JsonObject(), KEY, 2.5);
      if (sessionOf(shortTry) != null) held.add(sessionOf(shortTry));
      JsonObject deadline = summary(shortTry);
      deadline.addProperty("deadline_s", 2.5);
      out.add("deadline", deadline);

      // 3. Another job finishes 3.5 s from now and frees a thread; meanwhile one more launch retries.
      double[] freedAt = new double[1];
      Thread freeing = new Thread(() -> {
        try {
          Thread.sleep(3500);
          end(held.remove(0));
          freedAt[0] = at();
        } catch (Exception e) { throw new RuntimeException(e); }
      });
      freeing.start();
      JsonObject extra = launchWithRetry(new JsonObject(), KEY, 30);
      freeing.join();
      out.addProperty("freed_at_s", freedAt[0]);
      if (sessionOf(extra) != null) held.add(sessionOf(extra));
      out.add("extra", summary(extra));
    } finally {
      for (String id : new ArrayList<>(held)) end(id);
      held.clear();
    }

    // 4. Answers that a retry can't fix: a bad option and a bad key, each tried once.
    JsonObject badBody = new JsonObject();
    badBody.addProperty("memory", 5);
    JsonObject badOption = launchWithRetry(badBody, KEY, 30);
    JsonObject badKey = launchWithRetry(new JsonObject(), "cdpfleet_not_a_real_key", 30);
    for (JsonObject r : List.of(badOption, badKey)) if (sessionOf(r) != null) end(sessionOf(r));
    out.add("bad_option", badOption);
    out.add("bad_key", badKey);

    Thread.sleep(3000);
    out.addProperty("threads_left", JsonParser.parseString(call("GET", "/v1/me/threads").body()).getAsJsonObject()
        .getAsJsonArray("threads").size());
    out.addProperty("measured_at", LocalDate.now().toString());
    System.out.println(GSON.toJson(out));
  }
}
