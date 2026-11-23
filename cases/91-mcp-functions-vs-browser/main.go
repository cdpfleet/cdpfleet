// No MCP SDK here: the official Go SDK needs Go 1.23+, so this speaks the protocol directly —
// JSON-RPC 2.0 over Streamable HTTP, with the standard library only.
// env: CDPFLEET_API_KEY, PROXY_URL
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

const mcpURL = "https://cdpfleet.com/mcp"
const api = "https://cdpfleet.com"

var key = os.Getenv("CDPFLEET_API_KEY")
var proxy = os.Getenv("PROXY_URL")
var httpc = &http.Client{Timeout: 120 * time.Second}
var since = time.Now().Add(-time.Minute).UTC().Format(time.RFC3339)

// The same two reads both ways: the page as text, plus a few values picked by CSS selector.
type Target struct {
	Name, URL string
	Pick      [][2]string
}

var targets = []Target{
	{"book", "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html", [][2]string{{"title", "h1"}, {"price", ".price_color"}, {"stock", ".availability"}}},
	{"wikipedia", "https://en.wikipedia.org/wiki/Web_scraping", [][2]string{{"title", "h1"}, {"updated", "#footer-info-lastmod"}}},
}

// evaluate calls an arrow function given as text.
func pickIn(pick [][2]string) string {
	fields := []string{}
	for _, p := range pick {
		css, _ := json.Marshal(p[1])
		fields = append(fields, fmt.Sprintf("%s: q(%s)", p[0], css))
	}
	return "() => { const q = (s) => document.querySelector(s)?.textContent.trim() ?? null; return { " + strings.Join(fields, ", ") + " }; }"
}

func pickMap(pick [][2]string) map[string]string {
	m := map[string]string{}
	for _, p := range pick {
		m[p[0]] = p[1]
	}
	return m
}

type Call struct {
	Tool  string `json:"tool"`
	Ms    int64  `json:"ms"`
	Error bool   `json:"error"`
}

// One MCP session. A script authenticates with its API key as a bearer token.
type Conn struct {
	session string
	nextID  int
}

// post sends one JSON-RPC message and returns the response for its id (the server answers
// with JSON or with a short event stream).
func (c *Conn) post(msg map[string]any) (map[string]any, error) {
	body, _ := json.Marshal(msg)
	req, _ := http.NewRequest("POST", mcpURL, bytes.NewReader(body))
	req.Header.Set("authorization", "Bearer "+key)
	req.Header.Set("content-type", "application/json")
	req.Header.Set("accept", "application/json, text/event-stream")
	req.Header.Set("mcp-protocol-version", "2025-06-18")
	if c.session != "" {
		req.Header.Set("mcp-session-id", c.session)
	}
	res, err := httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if s := res.Header.Get("mcp-session-id"); s != "" {
		c.session = s
	}
	if res.StatusCode == http.StatusAccepted { // a notification: nothing comes back
		return nil, nil
	}
	if res.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("HTTP %d: %s", res.StatusCode, b)
	}
	var payloads [][]byte
	if strings.HasPrefix(res.Header.Get("content-type"), "text/event-stream") {
		sc := bufio.NewScanner(res.Body)
		sc.Buffer(make([]byte, 1<<20), 8<<20)
		for sc.Scan() {
			if line := sc.Text(); strings.HasPrefix(line, "data:") {
				payloads = append(payloads, []byte(strings.TrimSpace(line[5:])))
			}
		}
	} else {
		b, _ := io.ReadAll(res.Body)
		payloads = append(payloads, b)
	}
	for _, p := range payloads {
		var m map[string]any
		if json.Unmarshal(p, &m) == nil && m["id"] != nil && fmt.Sprint(m["id"]) == fmt.Sprint(msg["id"]) {
			if e, ok := m["error"]; ok {
				return nil, fmt.Errorf("JSON-RPC error: %v", e)
			}
			return m["result"].(map[string]any), nil
		}
	}
	return nil, fmt.Errorf("no response for request %v", msg["id"])
}

func (c *Conn) request(method string, params map[string]any) (map[string]any, error) {
	c.nextID++
	return c.post(map[string]any{"jsonrpc": "2.0", "id": c.nextID, "method": method, "params": params})
}

func connect() (*Conn, error) {
	c := &Conn{}
	if _, err := c.request("initialize", map[string]any{
		"protocolVersion": "2025-06-18", "capabilities": map[string]any{},
		"clientInfo": map[string]any{"name": "cdpfleet-case-91", "version": "1.0.0"},
	}); err != nil {
		return nil, err
	}
	_, err := c.post(map[string]any{"jsonrpc": "2.0", "method": "notifications/initialized"})
	return c, err
}

// terminate ends the MCP session (DELETE), as a client does when it's done.
func (c *Conn) terminate() {
	req, _ := http.NewRequest("DELETE", mcpURL, nil)
	req.Header.Set("authorization", "Bearer "+key)
	req.Header.Set("mcp-session-id", c.session)
	if res, err := httpc.Do(req); err == nil {
		res.Body.Close()
	}
}

func (c *Conn) call(log *[]Call, name string, args map[string]any) (string, bool) {
	t := time.Now()
	r, err := c.request("tools/call", map[string]any{"name": name, "arguments": args})
	if err != nil {
		panic(err)
	}
	var parts []string
	for _, item := range r["content"].([]any) {
		if m := item.(map[string]any); m["type"] == "text" {
			parts = append(parts, m["text"].(string))
		}
	}
	isErr, _ := r["isError"].(bool)
	*log = append(*log, Call{Tool: name, Ms: time.Since(t).Milliseconds(), Error: isErr})
	return strings.Join(parts, "\n"), isErr
}

// A shared proxy drops the odd connection: one retry of a failed page load.
func (c *Conn) retried(log *[]Call, name string, args map[string]any) (string, bool) {
	text, isErr := c.call(log, name, args)
	if isErr {
		return c.call(log, name, args)
	}
	return text, isErr
}

func firstLine(s string) string { return strings.SplitN(s, "\n", 2)[0] }
func parseJSON(s string) any    { var v any; json.Unmarshal([]byte(s), &v); return v }

var sessionRe = regexp.MustCompile(`session ([0-9a-f-]{36})`)
var extractRe = regexp.MustCompile(`extract: (\{[\s\S]*?\n\})`)

func sessionID(text string) string {
	if m := sessionRe.FindStringSubmatch(text); m != nil {
		return m[1]
	}
	return ""
}

func launchArgs() map[string]any {
	return map[string]any{"browser": "chromium", "headless": true, "proxy": proxy, "record": false}
}

// The account's history: a Function call is a "function:scrape" record, a browser its own session.
// Billed thread-seconds = (ended_at - started_at) × weight.
type Session struct {
	SessionID string     `json:"session_id"`
	Engine    string     `json:"engine"`
	Weight    int        `json:"weight"`
	StartedAt time.Time  `json:"started_at"`
	EndedAt   *time.Time `json:"ended_at"`
}

func history(match func(Session) bool) []Session {
	for i := 0; i < 30; i++ {
		req, _ := http.NewRequest("GET", api+"/v1/me/sessions?limit=200&from="+url.QueryEscape(since), nil)
		req.Header.Set("x-api-key", key)
		res, err := httpc.Do(req)
		if err != nil {
			panic(err)
		}
		var body struct{ Sessions []Session }
		json.NewDecoder(res.Body).Decode(&body)
		res.Body.Close()
		found, done := []Session{}, true
		for _, s := range body.Sessions {
			if match(s) {
				found = append(found, s)
				done = done && s.EndedAt != nil
			}
		}
		if len(found) > 0 && done {
			return found
		}
		time.Sleep(2 * time.Second)
	}
	return nil
}

func threadSeconds(s Session) float64 {
	return math.Round(float64(s.EndedAt.Sub(s.StartedAt).Milliseconds()*int64(s.Weight))/100) / 10
}

func total(records []Session) float64 {
	sum := 0.0
	for _, s := range records {
		sum += threadSeconds(s)
	}
	return math.Round(sum*10) / 10
}

// ---- 1. Functions: one scrape call per page, no browser to drive.
func functions() map[string]any {
	log := []Call{}
	c, err := connect()
	if err != nil {
		panic(err)
	}
	start := time.Now()
	reads := []map[string]any{}
	for _, tg := range targets {
		text, _ := c.retried(&log, "scrape", map[string]any{"url": tg.URL, "formats": []string{"markdown"}, "extract": pickMap(tg.Pick)})
		// "200 <url>\n\nextract: {…}\n\n--- markdown ---\n…"
		var picked any
		if m := extractRe.FindStringSubmatch(text); m != nil {
			picked = parseJSON(m[1])
		}
		chars := 0
		if parts := strings.SplitN(text, "--- markdown ---\n", 2); len(parts) > 1 {
			chars = len([]rune(parts[1]))
		}
		reads = append(reads, map[string]any{"page": tg.Name, "status": strings.SplitN(text, " ", 2)[0], "picked": picked, "text_chars": chars})
	}
	wall := time.Since(start).Milliseconds()
	end := time.Now()
	c.terminate()
	billed := history(func(s Session) bool {
		return s.Engine == "function:scrape" && !s.StartedAt.Before(start.Add(-time.Second)) && !s.StartedAt.After(end)
	})
	return map[string]any{"reads": reads, "wall_ms": wall, "records": len(billed), "thread_seconds": total(billed), "calls": log}
}

// ---- 2. Driving a browser: launch, then navigate + evaluate + snapshot per page, then close.
// pause stands in for the model thinking between tool calls; the browser is billed meanwhile.
func browser(pause time.Duration) map[string]any {
	log := []Call{}
	c, err := connect()
	if err != nil {
		panic(err)
	}
	t := time.Now()
	launched, _ := c.call(&log, "launch_browser", launchArgs())
	sid := sessionID(launched)
	reads := []map[string]any{}
	for _, tg := range targets {
		time.Sleep(pause)
		nav, _ := c.retried(&log, "navigate", map[string]any{"url": tg.URL})
		time.Sleep(pause)
		picked, _ := c.call(&log, "evaluate", map[string]any{"expression": pickIn(tg.Pick)})
		time.Sleep(pause)
		snap, _ := c.call(&log, "snapshot", map[string]any{})
		reads = append(reads, map[string]any{"page": tg.Name, "status": strings.SplitN(nav, " ", 2)[0], "picked": parseJSON(picked), "text_chars": len([]rune(snap))})
	}
	time.Sleep(pause)
	closedText, _ := c.call(&log, "close_browser", map[string]any{})
	wall := time.Since(t).Milliseconds()
	c.terminate()
	billed := history(func(s Session) bool { return s.SessionID == sid })
	out := map[string]any{"pause_ms": pause.Milliseconds(), "session_id": sid, "launched": strings.SplitN(launched, ". ", 2)[0],
		"closed": strings.HasPrefix(closedText, "Session "+sid+" ended"), "reads": reads, "wall_ms": wall,
		"engine": nil, "weight": nil, "thread_seconds": total(billed), "calls": log}
	if len(billed) > 0 {
		out["engine"], out["weight"] = billed[0].Engine, billed[0].Weight
	}
	return out
}

// ---- 3. Two agents on one key, each in its own MCP session, each with its own named browser.
type Agent struct {
	name, sessionID string
	conn            *Conn
	log             []Call
	asNamed         bool
	seen            any
}

func agent(name, pageURL string) *Agent {
	c, err := connect()
	if err != nil {
		panic(err)
	}
	a := &Agent{name: name, conn: c}
	args := launchArgs()
	args["browser_name"] = name
	launched, _ := c.call(&a.log, "launch_browser", args)
	a.sessionID, a.asNamed = sessionID(launched), strings.Contains(launched, `as "`+name+`"`)
	c.retried(&a.log, "navigate", map[string]any{"url": pageURL, "browser_name": name})
	seen, _ := c.call(&a.log, "evaluate", map[string]any{"expression": "({ url: location.href, title: document.title })", "browser_name": name})
	a.seen = parseJSON(seen)
	return a
}

func liveSessions(a *Agent) int {
	text, _ := a.conn.call(&a.log, "account", map[string]any{})
	var acc struct {
		LiveSessions int `json:"live_sessions"`
	}
	json.Unmarshal([]byte(text), &acc)
	return acc.LiveSessions
}

func named() map[string]any {
	var a, b *Agent
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); a = agent("research", targets[0].URL) }()
	go func() { defer wg.Done(); b = agent("checkout", targets[1].URL) }()
	wg.Wait()
	// Without browser_name, a tool drives "default" — which neither agent launched.
	unnamed, unnamedErr := b.conn.call(&b.log, "navigate", map[string]any{"url": targets[0].URL})
	during := liveSessions(a)
	closed := map[string]bool{}
	for _, x := range []*Agent{a, b} {
		text, _ := x.conn.call(&x.log, "close_browser", map[string]any{"browser_name": x.name})
		closed[x.name] = strings.HasPrefix(text, "Session "+x.sessionID+" ended")
	}
	// The live count follows the router's view of the key: read it until both are gone (up to 15 s).
	closedAt := time.Now()
	after := -1
	for i := 0; i < 15; i++ {
		if after = liveSessions(a); after == 0 {
			break
		}
		time.Sleep(time.Second)
	}
	var zeroAfter any
	if after == 0 {
		zeroAfter = time.Since(closedAt).Milliseconds()
	}
	mcpSessions := map[string]bool{a.conn.session: true, b.conn.session: true}
	billed := map[string]float64{}
	agents := []map[string]any{}
	for _, x := range []*Agent{a, b} {
		x.conn.terminate()
		id := x.sessionID
		billed[x.name] = total(history(func(s Session) bool { return s.SessionID == id }))
		agents = append(agents, map[string]any{"browser_name": x.name, "as_named": x.asNamed, "session_id": x.sessionID, "seen": x.seen, "calls": x.log})
	}
	return map[string]any{
		"agents":                    agents,
		"distinct_mcp_sessions":     len(mcpSessions),
		"distinct_browser_sessions": len(map[string]bool{a.sessionID: true, b.sessionID: true}),
		"unnamed":                   map[string]any{"error": unnamedErr, "text": firstLine(unnamed)},
		"live_sessions_during":      during,
		"closed":                    closed,
		"live_sessions_after":       after,
		"live_zero_after_ms":        zeroAfter,
		"thread_seconds":            billed,
	}
}

func main() {
	out := map[string]any{"language": "go", "functions": functions(), "browser": browser(0), "browser_paced": browser(3 * time.Second)}
	out["named"] = named()
	out["measured_at"] = time.Now().UTC().Format("2006-01-02")
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	enc.Encode(out)
}
