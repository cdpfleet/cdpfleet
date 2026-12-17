// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/quickstart).
// env: CDPFLEET_API_KEY
// Five public pages, one after another in one browser: each loaded with everything, again with everything (how much a
// page changes by itself), then once per category blocked — the categories and rules of the What can be blocked tool.
package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/playwright-community/playwright-go"
)

var key = os.Getenv("CDPFLEET_API_KEY")

var pages = [][2]string{
	{"news front page", "https://www.theguardian.com/international"},
	{"docs page", "https://developer.mozilla.org/en-US/docs/Web/HTML"},
	{"Wikipedia article", "https://en.wikipedia.org/wiki/Web_scraping"},
	{"shop category page", "https://www.ikea.com/us/en/cat/chairs-fu002/"},
	{"scraping sandbox", "https://books.toscrape.com/"},
}

// The tool's "trackers" hosts (analytics, ads, tag managers); a host matches itself and its subdomains.
var trackers = []string{"google-analytics.com", "analytics.google.com", "googletagmanager.com", "doubleclick.net", "googlesyndication.com",
	"googleadservices.com", "adservice.google.com", "facebook.net", "connect.facebook.net", "hotjar.com", "clarity.ms", "segment.io",
	"segment.com", "mixpanel.com", "amplitude.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "adnxs.com",
	"amazon-adsystem.com", "scorecardresearch.com", "quantserve.com", "bat.bing.com", "ads-twitter.com", "ads.linkedin.com",
	"snap.licdn.com", "analytics.tiktok.com", "ct.pinterest.com", "tealiumiq.com", "adobedtm.com", "newrelic.com", "nr-data.net",
	"fullstory.com", "mouseflow.com", "chartbeat.com", "heapanalytics.com", "yieldmo.com", "pubmatic.com", "rubiconproject.com",
	"openx.net", "casalemedia.com", "adsrvr.org"}

func isTracker(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := u.Hostname()
	for _, h := range trackers {
		if host == h || strings.HasSuffix(host, "."+h) {
			return true
		}
	}
	return false
}

// Which category a request belongs to; a request can be in two (a tracker's image).
var categoryNames = []string{"images", "fonts", "media", "trackers", "stylesheets"}

func inCategory(k string, req playwright.Request) bool {
	switch k {
	case "images":
		return req.ResourceType() == "image"
	case "fonts":
		return req.ResourceType() == "font"
	case "media":
		return req.ResourceType() == "media"
	case "trackers":
		return isTracker(req.URL())
	case "stylesheets":
		return req.ResourceType() == "stylesheet"
	}
	return false
}

// The share of pixels whose colour moved by more than 48 (sum over R, G, B): the tool's measure, run in the browser.
const diffJS = `async ([a, b]) => {
  const pixels = async (b64) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
    g.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
  };
  const x = await pixels(a), y = await pixels(b);
  const w = Math.min(x.w, y.w), h = Math.min(x.h, y.h), total = Math.max(x.w, y.w) * Math.max(x.h, y.h);
  let changed = total - w * h;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = (r * x.w + c) * 4, j = (r * y.w + c) * 4;
    if (Math.abs(x.d[i] - y.d[j]) + Math.abs(x.d[i + 1] - y.d[j + 1]) + Math.abs(x.d[i + 2] - y.d[j + 2]) > 48) changed++;
  }
  return changed / total;
}`

func verdict(d float64) string {
	if d < 0.01 {
		return "same"
	}
	if d < 0.05 {
		return "small changes"
	}
	return "changes the page"
}

func launch(name string, options map[string]any) (map[string]any, error) {
	body, _ := json.Marshal(options)
	req, _ := http.NewRequest("POST", "https://starter.cdpfleet.com/"+name+"/session", bytes.NewReader(body))
	req.Header.Set("x-api-key", key)
	req.Header.Set("content-type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("launch %s: %s %s", name, res.Status, msg)
	}
	var session map[string]any
	return session, json.NewDecoder(res.Body).Decode(&session)
}

type count struct {
	Requests int   `json:"requests"`
	Bytes    int64 `json:"bytes"`
}

type loaded struct {
	status   any
	title    string
	shot     string
	requests int
	bytes    int64
	blocked  int
	by       map[string]*count
}

// One load in a fresh context (empty cache): every byte on the wire, by category, and a screenshot.
func load(browser playwright.Browser, target, block string) loaded {
	context, err := browser.NewContext(playwright.BrowserNewContextOptions{Viewport: &playwright.Size{Width: 1366, Height: 900}})
	if err != nil {
		log.Fatal(err)
	}
	defer context.Close()
	// Every load goes through the same handler, so the blocked and unblocked loads differ only in what is aborted.
	context.Route("**/*", func(route playwright.Route) {
		if block != "" && inCategory(block, route.Request()) {
			route.Abort()
		} else {
			route.Continue()
		}
	})
	page, _ := context.NewPage()
	var mu sync.Mutex
	var wg sync.WaitGroup
	seen := loaded{by: map[string]*count{}}
	for _, k := range categoryNames {
		seen.by[k] = &count{}
	}
	finished := func(req playwright.Request) {
		wg.Add(1)
		defer wg.Done()
		s, err := req.Sizes()
		if err != nil {
			return
		}
		n := int64(s.RequestHeadersSize + s.RequestBodySize + s.ResponseHeadersSize + s.ResponseBodySize)
		mu.Lock()
		defer mu.Unlock()
		seen.requests++
		seen.bytes += n
		for _, k := range categoryNames {
			if inCategory(k, req) {
				seen.by[k].Requests++
				seen.by[k].Bytes += n
			}
		}
	}
	page.OnRequestFinished(finished)
	page.OnRequestFailed(func(playwright.Request) { mu.Lock(); seen.blocked++; mu.Unlock() })
	answer, err := page.Goto(target, playwright.PageGotoOptions{WaitUntil: playwright.WaitUntilStateDomcontentloaded, Timeout: playwright.Float(60000)})
	if err != nil {
		log.Fatal(err)
	}
	// DOM ready, then the same fixed 5 s for every load ('load' can wait forever on a blocked video).
	page.WaitForTimeout(5000)
	png, err := page.Screenshot()
	if err != nil {
		log.Fatal(err)
	}
	seen.title, _ = page.Title()
	page.RemoveListener("requestfinished", finished)
	time.Sleep(200 * time.Millisecond) // let handlers already started register themselves
	wg.Wait()
	if answer != nil {
		seen.status = answer.Status()
	}
	seen.shot = base64.StdEncoding.EncodeToString(png)
	mu.Lock()
	defer mu.Unlock()
	return seen
}

func round(x float64, places float64) float64 {
	p := math.Pow(10, places)
	return math.Round(x*p) / p
}

func main() {
	session, err := launch("chrome", map[string]any{"headless": "new"})
	if err != nil {
		log.Fatal(err)
	}
	pw, err := playwright.Run(&playwright.RunOptions{SkipInstallBrowsers: true})
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()
	browser, err := pw.Chromium.Connect(session["wsUrl"].(string), playwright.BrowserTypeConnectOptions{Headers: map[string]string{"x-api-key": key}})
	if err != nil {
		log.Fatal(err)
	}
	defer browser.Close()

	sc, _ := browser.NewContext()
	scratch, _ := sc.NewPage() // where the screenshots are compared
	diff := func(a, b string) float64 {
		v, err := scratch.Evaluate(diffJS, []string{a, b})
		if err != nil {
			log.Fatal(err)
		}
		f, _ := v.(float64)
		if i, ok := v.(int); ok {
			f = float64(i)
		}
		return round(f, 4)
	}

	out := []map[string]any{}
	for _, p := range pages {
		full := load(browser, p[1], "")
		again := load(browser, p[1], "")
		blocked := map[string]any{}
		for _, k := range categoryNames {
			v := load(browser, p[1], k)
			d := diff(full.shot, v.shot)
			blocked[k] = map[string]any{"requests": v.requests, "failed": v.blocked, "bytes": v.bytes, "saved_bytes": full.bytes - v.bytes,
				"saved_ratio": round(1-float64(v.bytes)/float64(full.bytes), 3), "diff": d, "verdict": verdict(d)}
		}
		out = append(out, map[string]any{"kind": p[0], "url": p[1], "status": full.status, "title": full.title, "requests": full.requests,
			"bytes": full.bytes, "by_category": full.by, "again": map[string]any{"bytes": again.bytes, "diff": diff(full.shot, again.shot)},
			"blocked": blocked})
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	enc.Encode(map[string]any{"measured_at": time.Now().UTC().Format("2006-01-02"), "browser": "chrome " + browser.Version(),
		"viewport": "1366x900", "pages": out})
}
