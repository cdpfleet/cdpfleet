// Maven: com.google.code.gson:gson:2.11.0 (Java 17+). env: CDPFLEET_API_KEY
// Three how-to guides from one API call each (POST /v1/tools/guide): a browser on the fleet does the steps, takes a
// picture a step with the place framed, and answers with the guide as one HTML file and a PowerPoint. The second guide
// names a link by its text where the page has several with that text; the third gives a selector instead.
import com.google.gson.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.regex.*;

public class Main {
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();
  static final String GUIDES = """
    [
      {"url": "https://en.wikipedia.org/wiki/Web_browser", "name": "Save a Wikipedia article as a PDF", "steps": [
        {"action": "click", "selector": "#vector-page-tools-dropdown-checkbox", "say": "Open the Tools menu"},
        {"action": "click", "text": "Download as PDF"},
        {"action": "wait", "value": 1500}]},
      {"url": "https://www.python.org/", "name": "Get Python for Windows", "steps": [
        {"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
        {"action": "click", "text": "Windows"}]},
      {"url": "https://www.python.org/", "name": "Get Python for Windows", "steps": [
        {"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
        {"action": "click", "selector": "p a[href=\\"/downloads/windows/\\"]", "say": "Under \\"Looking for Python with a different OS?\\", click Windows"},
        {"action": "wait", "value": 1000}]}
    ]""";

  static byte[] fetch(String url) throws Exception {
    HttpResponse<byte[]> r = HTTP.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(60)).build(), HttpResponse.BodyHandlers.ofByteArray());
    if (r.statusCode() != 200) throw new RuntimeException("GET " + url + " " + r.statusCode());
    return r.body();
  }

  static int count(String re, String s) {
    Matcher m = Pattern.compile(re).matcher(s);
    int n = 0;
    while (m.find()) n++;
    return n;
  }

  public static void main(String[] args) throws Exception {
    JsonArray guides = new JsonArray();
    for (JsonElement ge : JsonParser.parseString(GUIDES).getAsJsonArray()) {
      JsonObject g = ge.getAsJsonObject();
      long t0 = System.nanoTime();
      HttpRequest req = HttpRequest.newBuilder(URI.create("https://cdpfleet.com/v1/tools/guide")).timeout(Duration.ofSeconds(120))
        .header("x-api-key", KEY).header("content-type", "application/json").POST(HttpRequest.BodyPublishers.ofString(g.toString())).build();
      HttpResponse<String> res = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() != 200 && res.statusCode() != 202) throw new RuntimeException("guide " + res.statusCode() + " " + res.body());
      JsonObject run = JsonParser.parseString(res.body()).getAsJsonObject();
      // A guide that takes longer than 55 s answers 202 "running": ask its run until it's done.
      while ("running".equals(run.get("status").getAsString())) {
        HttpRequest q = HttpRequest.newBuilder(URI.create(run.get("status_url").getAsString() + "?wait=55")).timeout(Duration.ofSeconds(120)).header("x-api-key", KEY).build();
        run = JsonParser.parseString(HTTP.send(q, HttpResponse.BodyHandlers.ofString()).body()).getAsJsonObject();
      }
      double seconds = Math.round((System.nanoTime() - t0) / 1e8) / 10.0;
      JsonObject r = run.has("result") ? run.getAsJsonObject("result") : new JsonObject();
      JsonObject files = r.has("files") ? r.getAsJsonObject("files") : new JsonObject();
      JsonObject out = new JsonObject();
      out.add("name", g.get("name"));
      out.add("url", g.get("url"));
      out.add("status", run.get("status"));
      out.addProperty("seconds", seconds);
      out.addProperty("ok", r.has("ok") && r.get("ok").getAsBoolean());
      if (r.has("failed")) {
        JsonObject f = r.getAsJsonObject("failed"), o = new JsonObject();
        for (String k : List.of("step", "error", "message")) o.add(k, f.get(k));
        out.add("failed", o);
      } else if (r.has("error")) {
        JsonObject o = new JsonObject();
        o.add("step", JsonNull.INSTANCE);
        o.add("error", r.get("error"));
        o.add("message", r.get("message"));
        out.add("failed", o);
      } else out.add("failed", JsonNull.INSTANCE);
      JsonArray steps = new JsonArray();
      if (r.has("steps")) for (JsonElement se : r.getAsJsonArray("steps")) {
        JsonObject s = se.getAsJsonObject(), o = new JsonObject();
        o.add("n", s.get("n"));
        o.add("action", s.get("action"));
        o.add("text", s.get("text"));
        o.addProperty("framed", s.has("box") && !s.get("box").isJsonNull());
        o.add("url", s.get("url"));
        String pic = s.get("picture").getAsString();
        o.add("picture_bytes", files.has(pic) ? files.getAsJsonObject(pic).get("bytes") : JsonNull.INSTANCE);
        steps.add(o);
      }
      out.add("steps", steps);
      out.add("html", JsonNull.INSTANCE);
      out.add("slides", JsonNull.INSTANCE);
      // The guide as one HTML file: every picture inside it, nothing loaded from elsewhere.
      if (files.has("guide")) {
        byte[] raw = fetch(files.getAsJsonObject("guide").get("url").getAsString());
        String html = new String(raw, StandardCharsets.UTF_8);
        JsonObject h = new JsonObject();
        h.addProperty("bytes", raw.length);
        h.addProperty("pictures", count("<img\\b", html));
        h.addProperty("inline_pictures", count("src=\"data:image/", html));
        h.addProperty("outside_loads", count("src=\"https?://", html));
        out.add("html", h);
      }
      // The PowerPoint: a zip with one ppt/slides/slideN.xml per slide.
      if (files.has("guide-slides")) {
        byte[] pptx = fetch(files.getAsJsonObject("guide-slides").get("url").getAsString());
        Set<String> names = new HashSet<>();
        Matcher m = Pattern.compile("ppt/slides/slide\\d+\\.xml").matcher(new String(pptx, StandardCharsets.ISO_8859_1));
        while (m.find()) names.add(m.group());
        JsonObject p = new JsonObject();
        p.addProperty("bytes", pptx.length);
        p.addProperty("zip", pptx.length > 1 && pptx[0] == 'P' && pptx[1] == 'K');
        p.addProperty("slides", names.size());
        out.add("slides", p);
      }
      guides.add(out);
    }
    JsonObject doc = new JsonObject();
    doc.addProperty("measured_at", Instant.now().toString());
    doc.addProperty("language", "java");
    doc.add("guides", guides);
    System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().serializeNulls().create().toJson(doc));
  }
}
