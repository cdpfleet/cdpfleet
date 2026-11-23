// Maven: io.modelcontextprotocol.sdk:mcp:2.1.0, com.google.code.gson:gson:2.11.0
// env: CDPFLEET_API_KEY, PROXY_URL
import com.google.gson.*;
import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.McpSyncClient;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.spec.McpSchema;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.function.Predicate;
import java.util.regex.*;
import java.util.stream.*;

public class Main {
  static final String API = "https://cdpfleet.com";
  static final String KEY = System.getenv("CDPFLEET_API_KEY");
  static final String PROXY = System.getenv("PROXY_URL");
  static final String SINCE = Instant.now().minusSeconds(60).toString();
  static final Pattern SESSION = Pattern.compile("session ([0-9a-f-]{36})");
  static final HttpClient HTTP = HttpClient.newHttpClient();

  // The same two reads both ways: the page as text, plus a few values picked by CSS selector.
  record Target(String name, String url, Map<String, String> pick) {}
  static final List<Target> TARGETS = List.of(
      new Target("book", "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html",
          orderedMap("title", "h1", "price", ".price_color", "stock", ".availability")),
      new Target("wikipedia", "https://en.wikipedia.org/wiki/Web_scraping",
          orderedMap("title", "h1", "updated", "#footer-info-lastmod")));

  static Map<String, String> orderedMap(String... kv) {
    var m = new LinkedHashMap<String, String>();
    for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
    return m;
  }

  // evaluate calls an arrow function given as text.
  static String pickIn(Map<String, String> pick) {
    String fields = pick.entrySet().stream().map(e -> e.getKey() + ": q(" + new Gson().toJson(e.getValue()) + ")").collect(Collectors.joining(", "));
    return "() => { const q = (s) => document.querySelector(s)?.textContent.trim() ?? null; return { " + fields + " }; }";
  }

  // One MCP session over Streamable HTTP; a script authenticates with its API key as a bearer token.
  // `seen` collects the MCP session ids the client sends (the transport adds the header itself).
  static McpSyncClient connect(Set<String> seen) {
    var transport = HttpClientStreamableHttpTransport.builder("https://cdpfleet.com")
        .endpoint("/mcp")
        .httpRequestCustomizer((builder, method, uri, body, ctx) -> {
          builder.header("Authorization", "Bearer " + KEY);
          builder.copy().build().headers().firstValue("mcp-session-id").ifPresent(seen::add);
        })
        .build();
    var client = McpClient.sync(transport).requestTimeout(Duration.ofSeconds(120)).build();
    client.initialize();
    return client;
  }

  record Result(String text, boolean error) {}

  static Result call(McpSyncClient client, List<Map<String, Object>> log, String name, Map<String, Object> args) {
    long t = System.currentTimeMillis();
    var r = client.callTool(new McpSchema.CallToolRequest(name, args));
    String text = r.content().stream().filter(c -> c instanceof McpSchema.TextContent)
        .map(c -> ((McpSchema.TextContent) c).text()).collect(Collectors.joining("\n"));
    boolean error = Boolean.TRUE.equals(r.isError());
    var entry = new LinkedHashMap<String, Object>();
    entry.put("tool", name); entry.put("ms", System.currentTimeMillis() - t); entry.put("error", error);
    synchronized (log) { log.add(entry); }
    return new Result(text, error);
  }

  // A shared proxy drops the odd connection: one retry of a failed page load.
  static Result retried(McpSyncClient client, List<Map<String, Object>> log, String name, Map<String, Object> args) {
    var r = call(client, log, name, args);
    return r.error() ? call(client, log, name, args) : r;
  }

  static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { throw new RuntimeException(e); } }
  static String firstLine(String s) { return s.split("\n", 2)[0]; }
  static String sessionId(String text) { var m = SESSION.matcher(text); return m.find() ? m.group(1) : ""; }
  static Map<String, Object> with(Map<String, Object> base, String k, Object v) { var m = new LinkedHashMap<>(base); m.put(k, v); return m; }
  static final Map<String, Object> LAUNCH = Map.of("browser", "chromium", "headless", true, "proxy", PROXY, "record", false);

  // The account's history: a Function call is a "function:scrape" record, a browser its own session.
  // Billed thread-seconds = (ended_at - started_at) × weight.
  record Billed(String engine, int weight, double threadSeconds) {}

  static List<Billed> history(Predicate<JsonObject> match) throws Exception {
    for (int i = 0; i < 30; i++) {
      var req = HttpRequest.newBuilder(URI.create(API + "/v1/me/sessions?limit=200&from=" + URLEncoder.encode(SINCE, StandardCharsets.UTF_8)))
          .header("x-api-key", KEY).build();
      var sessions = JsonParser.parseString(HTTP.send(req, HttpResponse.BodyHandlers.ofString()).body()).getAsJsonObject().getAsJsonArray("sessions");
      var found = new ArrayList<JsonObject>();
      for (var s : sessions) if (match.test(s.getAsJsonObject())) found.add(s.getAsJsonObject());
      if (!found.isEmpty() && found.stream().allMatch(s -> !s.get("ended_at").isJsonNull())) {
        return found.stream().map(s -> {
          long ms = Duration.between(Instant.parse(s.get("started_at").getAsString()), Instant.parse(s.get("ended_at").getAsString())).toMillis();
          int w = s.get("weight").getAsInt();
          return new Billed(s.get("engine").getAsString(), w, Math.round(ms * w / 100.0) / 10.0);
        }).toList();
      }
      Thread.sleep(2000);
    }
    return List.of();
  }

  static double total(List<Billed> records) { return Math.round(records.stream().mapToDouble(Billed::threadSeconds).sum() * 10) / 10.0; }

  // ---- 1. Functions: one scrape call per page, no browser to drive.
  static Map<String, Object> functions() throws Exception {
    var log = new ArrayList<Map<String, Object>>();
    var client = connect(new HashSet<>());
    var start = Instant.now();
    long t = System.currentTimeMillis();
    var reads = new ArrayList<Map<String, Object>>();
    for (var tg : TARGETS) {
      var r = retried(client, log, "scrape", Map.of("url", tg.url(), "formats", List.of("markdown"), "extract", tg.pick()));
      // "200 <url>\n\nextract: {…}\n\n--- markdown ---\n…"
      var m = Pattern.compile("extract: (\\{[\\s\\S]*?\\n\\})").matcher(r.text());
      var parts = r.text().split("--- markdown ---\n", 2);
      var read = new LinkedHashMap<String, Object>();
      read.put("page", tg.name());
      read.put("status", r.text().split(" ", 2)[0]);
      read.put("picked", m.find() ? JsonParser.parseString(m.group(1)) : null);
      read.put("text_chars", parts.length > 1 ? parts[1].length() : 0);
      reads.add(read);
    }
    long wall = System.currentTimeMillis() - t;
    var end = Instant.now();
    client.closeGracefully();
    var billed = history(s -> s.get("engine").getAsString().equals("function:scrape")
        && !Instant.parse(s.get("started_at").getAsString()).isBefore(start.minusSeconds(1))
        && !Instant.parse(s.get("started_at").getAsString()).isAfter(end));
    var out = new LinkedHashMap<String, Object>();
    out.put("reads", reads); out.put("wall_ms", wall); out.put("records", billed.size()); out.put("thread_seconds", total(billed)); out.put("calls", log);
    return out;
  }

  // ---- 2. Driving a browser: launch, then navigate + evaluate + snapshot per page, then close.
  // pauseMs stands in for the model thinking between tool calls; the browser is billed meanwhile.
  static Map<String, Object> browser(long pauseMs) throws Exception {
    var log = new ArrayList<Map<String, Object>>();
    var client = connect(new HashSet<>());
    long t = System.currentTimeMillis();
    var launched = call(client, log, "launch_browser", LAUNCH).text();
    String sid = sessionId(launched);
    var reads = new ArrayList<Map<String, Object>>();
    for (var tg : TARGETS) {
      sleep(pauseMs);
      var nav = retried(client, log, "navigate", Map.of("url", tg.url()));
      sleep(pauseMs);
      var picked = JsonParser.parseString(call(client, log, "evaluate", Map.of("expression", pickIn(tg.pick()))).text());
      sleep(pauseMs);
      var snap = call(client, log, "snapshot", Map.of()).text();
      var read = new LinkedHashMap<String, Object>();
      read.put("page", tg.name()); read.put("status", nav.text().split(" ", 2)[0]); read.put("picked", picked); read.put("text_chars", snap.length());
      reads.add(read);
    }
    sleep(pauseMs);
    boolean closed = call(client, log, "close_browser", Map.of()).text().startsWith("Session " + sid + " ended");
    long wall = System.currentTimeMillis() - t;
    client.closeGracefully();
    var billed = history(s -> s.get("session_id").getAsString().equals(sid));
    var out = new LinkedHashMap<String, Object>();
    out.put("pause_ms", pauseMs); out.put("session_id", sid); out.put("launched", launched.split("\\. ", 2)[0]); out.put("closed", closed);
    out.put("reads", reads); out.put("wall_ms", wall);
    out.put("engine", billed.isEmpty() ? null : billed.get(0).engine()); out.put("weight", billed.isEmpty() ? null : billed.get(0).weight());
    out.put("thread_seconds", total(billed)); out.put("calls", log);
    return out;
  }

  // ---- 3. Two agents on one key, each in its own MCP session, each with its own named browser.
  record Agent(String name, McpSyncClient client, Set<String> mcp, List<Map<String, Object>> log, String sessionId, boolean asNamed, JsonElement seen) {}

  static Agent agent(String name, String url) {
    var log = new ArrayList<Map<String, Object>>();
    var mcp = new HashSet<String>();
    var client = connect(mcp);
    var launched = call(client, log, "launch_browser", with(LAUNCH, "browser_name", name)).text();
    retried(client, log, "navigate", Map.of("url", url, "browser_name", name));
    var seen = JsonParser.parseString(call(client, log, "evaluate", Map.of("expression", "({ url: location.href, title: document.title })", "browser_name", name)).text());
    return new Agent(name, client, mcp, log, sessionId(launched), launched.contains("as \"" + name + "\""), seen);
  }

  static Map<String, Object> named() throws Exception {
    var fa = CompletableFuture.supplyAsync(() -> agent("research", TARGETS.get(0).url()));
    var fb = CompletableFuture.supplyAsync(() -> agent("checkout", TARGETS.get(1).url()));
    var a = fa.get();
    var b = fb.get();
    // Without browser_name, a tool drives "default" — which neither agent launched.
    var unnamed = call(b.client(), b.log(), "navigate", Map.of("url", TARGETS.get(0).url()));
    int during = JsonParser.parseString(call(a.client(), a.log(), "account", Map.of()).text()).getAsJsonObject().get("live_sessions").getAsInt();
    var closed = new LinkedHashMap<String, Object>();
    for (var x : List.of(a, b))
      closed.put(x.name(), call(x.client(), x.log(), "close_browser", Map.of("browser_name", x.name())).text().startsWith("Session " + x.sessionId() + " ended"));
    // The live count follows the router's view of the key: read it until both are gone (up to 15 s).
    long closedAt = System.currentTimeMillis();
    int after = -1;
    for (int i = 0; i < 15; i++) {
      after = JsonParser.parseString(call(a.client(), a.log(), "account", Map.of()).text()).getAsJsonObject().get("live_sessions").getAsInt();
      if (after == 0) break;
      sleep(1000);
    }
    Long zeroAfter = after == 0 ? System.currentTimeMillis() - closedAt : null;
    for (var x : List.of(a, b)) x.client().closeGracefully();
    var billed = new LinkedHashMap<String, Object>();
    for (var x : List.of(a, b)) billed.put(x.name(), total(history(s -> s.get("session_id").getAsString().equals(x.sessionId()))));
    var agents = new ArrayList<Map<String, Object>>();
    for (var x : List.of(a, b)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("browser_name", x.name()); m.put("as_named", x.asNamed()); m.put("session_id", x.sessionId()); m.put("seen", x.seen()); m.put("calls", x.log());
      agents.add(m);
    }
    var mcpSessions = new HashSet<String>();
    mcpSessions.addAll(a.mcp());
    mcpSessions.addAll(b.mcp());
    var out = new LinkedHashMap<String, Object>();
    out.put("agents", agents);
    out.put("distinct_mcp_sessions", mcpSessions.size());
    out.put("distinct_browser_sessions", new HashSet<>(List.of(a.sessionId(), b.sessionId())).size());
    out.put("unnamed", Map.of("error", unnamed.error(), "text", firstLine(unnamed.text())));
    out.put("live_sessions_during", during);
    out.put("closed", closed);
    out.put("live_sessions_after", after);
    out.put("live_zero_after_ms", zeroAfter);
    out.put("thread_seconds", billed);
    return out;
  }

  public static void main(String[] args) throws Exception {
    var result = new LinkedHashMap<String, Object>();
    result.put("language", "java");
    result.put("functions", functions());
    result.put("browser", browser(0));
    result.put("browser_paced", browser(3000));
    result.put("named", named());
    result.put("measured_at", LocalDate.now(ZoneOffset.UTC).toString());
    System.out.println(new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().serializeNulls().create().toJson(result));
    System.exit(0); // the SDK's HTTP client keeps non-daemon threads
  }
}
