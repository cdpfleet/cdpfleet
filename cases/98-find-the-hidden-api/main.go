// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/quickstart).
// env: CDPFLEET_API_KEY
// Four public pages, one after another: the Find the hidden API tool says which response holds a value; then the page
// is rendered in a cloud Chrome (time and bytes until that data arrived), and the public endpoint meant for the data
// is called directly with plain HTTP (time and bytes of one compressed answer).
package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/playwright-community/playwright-go"
)

var key = os.Getenv("CDPFLEET_API_KEY")

const ua = "cdpfleet-cases/1.0 (https://cdpfleet.com/docs/cases)" // Wikimedia asks API clients to say who they are

type obj = map[string]any

func at(v any, path ...any) any {
	for _, p := range path {
		switch k := p.(type) {
		case string:
			m, _ := v.(obj)
			v = m[k]
		case int:
			a, _ := v.([]any)
			if k >= len(a) {
				return nil
			}
			v = a[k]
		}
	}
	return v
}

type target struct {
	kind, url, find string
	endpoint, path  *regexp.Regexp // nil endpoint: the article arrives as HTML
	direct          func(seen string) string
	value           func(j any) any
	values          func(j any) any
	own             bool // also try the page's own endpoint without the page
}

func titles(j any) any {
	out := []any{}
	for _, h := range at(j, "hits").([]any) {
		out = append(out, at(h, "title"))
	}
	return out
}

var targets = []target{
	{kind: "infinite-scroll sandbox", url: "https://quotes.toscrape.com/scroll", find: "Einstein",
		endpoint: regexp.MustCompile(`quotes\.toscrape\.com/api/quotes\?page=1`), path: regexp.MustCompile(`\.author\.name$`),
		direct: func(string) string { return "https://quotes.toscrape.com/api/quotes?page=1" },
		value:  func(j any) any { return at(j, "quotes", 0, "author", "name") }},
	// The page asks Algolia with a search key it ships; Hacker News Search publishes its own API for this.
	{kind: "site search", url: "https://hn.algolia.com/?q=playwright", find: "playwright",
		endpoint: regexp.MustCompile(`algolia(net)?\.(com|net)/1/indexes/[^/]+/query`), path: regexp.MustCompile(`^\$\.hits\[0\]\.title$`),
		direct: func(string) string { return "https://hn.algolia.com/api/v1/search?query=playwright" },
		value:  func(j any) any { return at(j, "hits", 0, "title") }, values: titles},
	{kind: "stats dashboard", url: "https://pageviews.wmcloud.org/?project=en.wikipedia.org&pages=Web_scraping&range=latest-30", find: "Web scraping",
		endpoint: regexp.MustCompile(`pageviews\.wmcloud\.org/api/metrics/pageviews/`), path: regexp.MustCompile(`^\$\.pages\[0\]\.title$`),
		// The same days from the Wikimedia REST API, which is documented for direct use.
		direct: func(seen string) string {
			u, _ := url.Parse(seen)
			q := u.Query()
			d := func(k string) string { return strings.ReplaceAll(q.Get(k), "-", "") }
			return "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/Web_scraping/daily/" + d("start") + "/" + d("end")
		},
		value: func(j any) any {
			if t := at(j, "pages", 0, "total"); t != nil {
				return t
			}
			sum := 0.0
			for _, i := range at(j, "items").([]any) {
				sum += at(i, "views").(float64)
			}
			return sum
		}, own: true},
	{kind: "encyclopedia article", url: "https://en.wikipedia.org/wiki/Web_scraping", find: "Web scraping",
		direct: func(string) string { return "https://en.wikipedia.org/api/rest_v1/page/summary/Web_scraping" },
		value:  func(j any) any { return at(j, "title") }},
}

func ms(t0 time.Time) int64 { return time.Since(t0).Milliseconds() }

func postJSON(u string, body any, timeout time.Duration) (int, any, error) {
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", u, bytes.NewReader(b))
	req.Header.Set("x-api-key", key)
	req.Header.Set("content-type", "application/json")
	res, err := (&http.Client{Timeout: timeout}).Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()
	var out any
	err = json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out, err
}

// One Toolbox run: POST /v1/tools/hidden-api, waiting up to 55 s for the answer.
func findHiddenAPI(t target) obj {
	t0 := time.Now()
	// 4 s after the load: search boxes ask late
	status, run, err := postJSON("https://cdpfleet.com/v1/tools/hidden-api", obj{"url": t.url, "find": t.find, "wait_for": 4000}, 90*time.Second)
	if err != nil || status != 200 {
		log.Fatalf("hidden-api %d %v %v", status, err, run)
	}
	r, _ := at(run, "result").(obj)
	if r == nil || r["error"] != nil || r["requests"] == nil {
		log.Fatalf("hidden-api run %v: %v", at(run, "run_id"), r)
	}
	found, _ := r["found"].([]any)
	// Where the value is: the path we read below if the tool lists it (a value can be in several fields).
	var hit obj
	if t.endpoint != nil {
		for _, f := range found {
			fm := f.(obj)
			u, _ := fm["url"].(string)
			if fm["source"] != "request" || !t.endpoint.MatchString(u) {
				continue
			}
			if hit == nil {
				hit = fm
			}
			if t.path.MatchString(fm["path"].(string)) {
				hit = fm
				break
			}
		}
	}
	out := obj{"ms": ms(t0), "status": r["http_status"], "json_requests": r["json_requests"], "embedded": len(r["embedded"].([]any)),
		"found": len(found), "endpoint": nil, "endpoint_url": nil, "path": nil, "endpoint_bytes": nil, "page_value": nil, "page_values": nil}
	if hit != nil {
		u := hit["url"].(string)
		out["endpoint"], out["endpoint_url"], out["path"] = strings.SplitN(u, "?", 2)[0], u, hit["path"]
		for _, q := range r["requests"].([]any) {
			if at(q, "url") == u {
				out["endpoint_bytes"] = at(q, "bytes")
				out["page_value"] = t.value(at(q, "json"))
				if t.values != nil {
					out["page_values"] = t.values(at(q, "json"))
				}
				break
			}
		}
	}
	return out
}

// The page in a fresh context: time until the data response finished (the HTML for the article) and the load event,
// and the response bodies downloaded until both happened, as sent over the network (compressed).
func render(browser playwright.Browser, t target) obj {
	context, err := browser.NewContext()
	if err != nil {
		log.Fatal(err)
	}
	defer context.Close()
	tab, _ := context.NewPage()
	var mu sync.Mutex
	var bodies, requests int64
	dataMs := int64(-1)
	data := make(chan struct{})
	t0 := time.Now()
	tab.OnRequestFinished(func(req playwright.Request) {
		at := ms(t0)
		isData := req.ResourceType() == "document"
		if t.endpoint != nil {
			isData = t.endpoint.MatchString(req.URL())
		}
		mu.Lock()
		if isData && dataMs < 0 {
			dataMs = at
			close(data)
		}
		mu.Unlock()
		s, err := req.Sizes()
		if err != nil {
			return
		}
		mu.Lock()
		bodies += int64(s.ResponseBodySize)
		requests++
		mu.Unlock()
	})
	if _, err := tab.Goto(t.url, playwright.PageGotoOptions{WaitUntil: playwright.WaitUntilStateLoad, Timeout: playwright.Float(45000)}); err != nil {
		log.Fatal(err)
	}
	loadMs := ms(t0)
	select {
	case <-data:
	case <-time.After(20 * time.Second):
	}
	doneMs := ms(t0)
	time.Sleep(500 * time.Millisecond) // let the last sizes() calls land
	mu.Lock()
	defer mu.Unlock()
	var d any = dataMs
	if dataMs < 0 {
		d = nil
	}
	return obj{"load_ms": loadMs, "data_ms": d, "done_ms": doneMs, "requests": requests, "body_bytes": bodies}
}

type got struct {
	status   int
	ms       int64
	bytes    int
	encoding string
	body     []byte
}

// Plain HTTPS GET, gzip asked for: with the header set by hand, Go leaves the body compressed.
func get(u string) got {
	t0 := time.Now()
	req, _ := http.NewRequest("GET", u, nil)
	req.Header.Set("user-agent", ua)
	req.Header.Set("accept-encoding", "gzip")
	req.Header.Set("accept", "application/json")
	res, err := (&http.Client{Timeout: 30 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}).Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	g := got{status: res.StatusCode, ms: ms(t0), bytes: len(raw), encoding: res.Header.Get("content-encoding"), body: raw}
	if g.encoding == "gzip" {
		zr, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			log.Fatal(err)
		}
		g.body, _ = io.ReadAll(zr)
	}
	if g.encoding == "" {
		g.encoding = "none"
	}
	return g
}

func main() {
	status, session, err := postJSON("https://starter.cdpfleet.com/chrome/session", obj{"headless": "new"}, 60*time.Second)
	if err != nil || status != 200 {
		log.Fatalf("launch %d %v %v", status, err, session)
	}
	pw, err := playwright.Run(&playwright.RunOptions{SkipInstallBrowsers: true})
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()
	browser, err := pw.Chromium.Connect(at(session, "wsUrl").(string), playwright.BrowserTypeConnectOptions{Headers: map[string]string{"x-api-key": key}})
	if err != nil {
		log.Fatal(err)
	}
	defer browser.Close()

	pages := []obj{}
	for _, t := range targets {
		tool := findHiddenAPI(t)
		rendered := render(browser, t)
		seen, _ := tool["endpoint_url"].(string)
		directURL := t.direct(seen)
		d := get(directURL)
		var j any
		if err := json.Unmarshal(d.body, &j); err != nil {
			log.Fatalf("%s: %v", directURL, err)
		}
		direct := obj{"url": directURL, "status": d.status, "ms": d.ms, "bytes": d.bytes, "encoding": d.encoding, "value": t.value(j), "values": nil}
		if t.values != nil {
			direct["values"] = t.values(j)
		}
		out := obj{"kind": t.kind, "url": t.url, "find": t.find, "tool": tool, "rendered": rendered, "direct": direct}
		if t.own {
			o := get(seen)
			var e any
			json.Unmarshal(o.body, &e)
			out["own_endpoint"] = obj{"status": o.status, "error": at(e, "error", "code")}
		} else {
			// Published without the endpoint's query (Hacker News Search's carries the site's search key), except the
			// dashboard's, which the direct call is built from.
			delete(tool, "endpoint_url")
		}
		pages = append(pages, out)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	if err := enc.Encode(obj{"measured_at": time.Now().UTC().Format("2006-01-02"), "browser": "chrome " + browser.Version(), "pages": pages}); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
