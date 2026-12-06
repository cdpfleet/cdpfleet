// Java 21. Maven: com.google.code.gson:gson:2.11.0
// env: CDPFLEET_API_KEY (a paid plan: monitors aren't on Community)
import com.google.gson.*;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final String API = "https://cdpfleet.com";
  static final String LIVE_PAGE = "https://api.coinbase.com/v2/prices/BTC-USD/spot"; // a public price that moves every few seconds
  static final int MAX_RUNS = 4; // checks to trigger at most in the live part while waiting for a change
  static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();
  static final Gson GSON = new GsonBuilder().serializeNulls().setPrettyPrinting().disableHtmlEscaping().create();

  record Res(int status, JsonObject json) {}

  static Res api(String method, String path, JsonObject body) throws Exception {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(API + path)).timeout(Duration.ofSeconds(120)).header("x-api-key", KEY);
    if (body != null) b.header("content-type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(body.toString()));
    else b.method(method, HttpRequest.BodyPublishers.noBody());
    HttpResponse<String> res = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    JsonObject json;
    try { json = JsonParser.parseString(res.body()).getAsJsonObject(); } catch (Exception e) { json = new JsonObject(); }
    return new Res(res.statusCode(), json);
  }

  static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8); }
  static long ms(String iso) { return Instant.parse(iso).toEpochMilli(); }
  static double r1(double x) { return Math.round(x * 10) / 10.0; }
  static String str(JsonObject o, String k) { return o.get(k) == null || o.get(k).isJsonNull() ? null : o.get(k).getAsString(); }

  // Every change a monitor recorded, oldest first (the API pages newest first, 200 at a time).
  static List<JsonObject> allChanges(String id) throws Exception {
    List<JsonObject> out = new ArrayList<>();
    String cursor = null;
    while (true) {
      String q = "?limit=200" + (cursor != null ? "&cursor=" + enc(cursor) : "");
      JsonObject page = api("GET", "/v1/monitors/" + id + "/changes" + q, null).json();
      JsonArray ch = page.getAsJsonArray("changes");
      for (JsonElement c : ch) out.add(c.getAsJsonObject());
      if (ch.size() < 200) { Collections.reverse(out); return out; }
      cursor = str(page, "next_cursor");
    }
  }

  // The lines a change added, on one line: what the page said after it.
  static String added(String preview) {
    List<String> lines = new ArrayList<>();
    for (String l : preview.split("\n", -1)) if (l.startsWith("+") && !l.startsWith("+++")) lines.add(l.substring(1).trim());
    String s = String.join(" | ", lines);
    return s.length() > 120 ? s.substring(0, 120) : s;
  }

  static JsonObject change(JsonObject c) {
    JsonObject o = new JsonObject();
    o.addProperty("at", str(c, "at"));
    o.addProperty("added", added(str(c, "preview")));
    return o;
  }

  public static void main(String[] args) throws Exception {
    JsonObject out = new JsonObject();

    // 1. The report: every monitor on the account, what it checked and what it caught.
    JsonArray monitors = api("GET", "/v1/monitors", null).json().getAsJsonArray("monitors");
    JsonObject week = new JsonObject();
    JsonArray report = new JsonArray();
    List<String> created = new ArrayList<>();
    for (JsonElement mv : monitors) {
      JsonObject m = mv.getAsJsonObject();
      List<JsonObject> changes = allChanges(str(m, "monitor_id"));
      TreeMap<String, Integer> perDay = new TreeMap<>();
      for (JsonObject c : changes) perDay.merge(str(c, "at").substring(0, 10), 1, Integer::sum);
      double hours = (ms(str(m, "last_run_at")) - ms(str(m, "created_at"))) / 3600000.0;
      JsonObject e = new JsonObject();
      for (String k : List.of("url", "selector", "every", "created_at")) e.add(k, m.get(k));
      e.addProperty("hours_watched", r1(hours));
      e.add("checks", m.get("checks"));
      e.add("changes", m.get("changes"));
      e.addProperty("changes_listed", changes.size());
      e.add("changes_per_day", GSON.toJsonTree(perDay));
      e.add("last_status", m.get("last_status"));
      e.add("last_error", m.get("last_error"));
      e.add("first_change", changes.isEmpty() ? JsonNull.INSTANCE : change(changes.get(0)));
      e.add("last_change", changes.isEmpty() ? JsonNull.INSTANCE : change(changes.get(changes.size() - 1)));
      report.add(e);
      created.add(str(m, "created_at"));
    }
    week.add("monitors", report);

    // What the checks cost: each one is a function:scrape session in the account's history.
    if (monitors.size() > 0) {
      Collections.sort(created);
      String from = created.get(0);
      // up to a minute after the monitors' latest check, so checks run by hand afterwards don't count
      long latest = 0;
      for (JsonElement mv : monitors) latest = Math.max(latest, ms(str(mv.getAsJsonObject(), "last_run_at")));
      String to = Instant.ofEpochMilli(latest + 60000).toString();
      List<JsonObject> sessions = new ArrayList<>();
      while (true) {
        JsonArray page = api("GET", "/v1/me/sessions?from=" + enc(from) + "&to=" + enc(to) + "&limit=1000", null).json().getAsJsonArray("sessions");
        for (JsonElement s : page) sessions.add(s.getAsJsonObject());
        if (page.size() < 1000) break;
        to = str(page.get(page.size() - 1).getAsJsonObject(), "started_at"); // newest first: continue before the oldest one
      }
      TreeMap<String, Integer> ends = new TreeMap<>();
      double threadSeconds = 0;
      int n = 0;
      for (JsonObject s : sessions) {
        String end = str(s, "ended_at");
        if (!"function:scrape".equals(str(s, "engine")) || end == null) continue;
        n++;
        ends.merge(str(s, "end_reason"), 1, Integer::sum);
        threadSeconds += (ms(end) - ms(str(s, "started_at"))) / 1000.0 * s.get("weight").getAsDouble();
      }
      JsonObject billing = new JsonObject();
      billing.addProperty("from", from);
      billing.addProperty("scrape_sessions", n);
      billing.add("end_reasons", GSON.toJsonTree(ends));
      billing.addProperty("thread_seconds", Math.round(threadSeconds));
      if (n > 0) billing.addProperty("thread_seconds_per_check", r1(threadSeconds / n)); else billing.add("thread_seconds_per_check", JsonNull.INSTANCE);
      week.add("billing", billing);
    }
    out.add("week", week);

    // 2. Live: a fresh monitor on a page that moves, checked by hand until it reports a change, then deleted.
    JsonObject body = new JsonObject();
    body.addProperty("url", LIVE_PAGE);
    body.addProperty("format", "text");
    body.addProperty("every", "1h");
    Res createdRes = api("POST", "/v1/monitors", body);
    String id = str(createdRes.json(), "monitor_id");
    JsonObject live = new JsonObject();
    live.addProperty("create_status", createdRes.status());
    JsonArray runs = new JsonArray();
    try {
      for (int n = 1; n <= MAX_RUNS; n++) {
        JsonElement before = api("GET", "/v1/monitors/" + id, null).json().get("checks");
        Res run = api("POST", "/v1/monitors/" + id + "/run", null);
        long t0 = System.currentTimeMillis();
        JsonObject m;
        do { Thread.sleep(500); m = api("GET", "/v1/monitors/" + id, null).json(); }
        while (m.get("checks").equals(before) && System.currentTimeMillis() - t0 < 90000);
        JsonObject r = new JsonObject();
        r.addProperty("n", n);
        r.addProperty("run_status", run.status());
        r.add("status", m.get("last_status"));
        r.add("error", m.get("last_error"));
        r.addProperty("seconds", r1((System.currentTimeMillis() - t0) / 1000.0));
        runs.add(r);
        if ("changed".equals(str(m, "last_status"))) break;
        Thread.sleep(5000);
      }
      List<JsonObject> changes = allChanges(id);
      live.addProperty("changes", changes.size());
      if (changes.isEmpty()) live.add("change_added", JsonNull.INSTANCE);
      else live.addProperty("change_added", added(str(changes.get(0), "preview")).replaceAll("[0-9]", "0")); // the price itself varies
    } finally {
      JsonObject del = new JsonObject();
      del.addProperty("status", api("DELETE", "/v1/monitors/" + id, null).status());
      del.addProperty("get_after", api("GET", "/v1/monitors/" + id, null).status());
      live.add("deleted", del);
    }
    live.add("runs", runs);
    out.add("live", live);

    out.addProperty("measured_at", LocalDate.now(ZoneOffset.UTC).toString());
    System.out.println(GSON.toJson(out));
  }
}
