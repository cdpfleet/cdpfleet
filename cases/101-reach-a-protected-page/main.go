// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/start).
// env: CDPFLEET_DEDICATED_API_KEY (Reach a protected page comes with paid plans)
// A marketplace search behind a bot check, three ways, one after another:
//  1. plain: a headless Chrome of ours opens it straight away;
//  2. Reach a protected page: the tool tries its browser setups one by one, each on a fresh residential IP, until
//     one gets through, and hands back how (browser, launch options, proxy token, cookies, browser identity);
//  3. reuse: your own Playwright session started with what it handed back opens the page again.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/playwright-community/playwright-go"
)

const (
	api       = "https://cdpfleet.com"
	targetURL = "https://www.etsy.com/search?q=desk%20lamp"
)

type M = map[string]any

var (
	key    = os.Getenv("CDPFLEET_DEDICATED_API_KEY")
	client = &http.Client{Timeout: 180 * time.Second}
)

func call(method, url string, body any) M {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, url, rd)
	req.Header.Set("x-api-key", key)
	if body != nil {
		req.Header.Set("content-type", "application/json")
	}
	res, err := client.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		log.Fatalf("%s %s: %d %s", method, url, res.StatusCode, raw)
	}
	out := M{}
	json.Unmarshal(raw, &out)
	return out
}

func session(pw *playwright.Playwright, engine string, launch any) playwright.Browser {
	ws := call("POST", "https://starter.cdpfleet.com/"+engine+"/session", launch)["wsUrl"].(string)
	family := pw.Chromium
	if engine == "camoufox" || engine == "firefox" {
		family = pw.Firefox
	}
	b, err := family.Connect(ws, playwright.BrowserTypeConnectOptions{Headers: map[string]string{"x-api-key": key}})
	if err != nil {
		log.Fatal(err)
	}
	return b
}

// The page's response, or nil and the error's first line.
func goTo(page playwright.Page, url string) (playwright.Response, any) {
	res, err := page.Goto(url, playwright.PageGotoOptions{WaitUntil: playwright.WaitUntilStateDomcontentloaded, Timeout: playwright.Float(60000)})
	page.WaitForTimeout(5000)
	if err != nil {
		m := strings.SplitN(err.Error(), "\n", 2)[0]
		if len(m) > 160 {
			m = m[:160]
		}
		return nil, m
	}
	return res, nil
}

// Reached = an answer below 400 with more than 1,500 characters of text (the tool's own rule).
func look(page playwright.Page, res playwright.Response, started time.Time) M {
	text, _ := page.Locator("body").InnerText()
	title, _ := page.Title()
	var status any
	if res != nil {
		status = res.Status()
	}
	return M{"http_status": status, "title": title, "text_chars": len([]rune(text)),
		"mentions_query": strings.Contains(strings.ToLower(text), "desk lamp"), "seconds": math.Round(time.Since(started).Seconds()*10) / 10}
}

func obj(v any) M  { m, _ := v.(M); return m }
func size(v any) *playwright.Size {
	m := obj(v)
	return &playwright.Size{Width: int(m["width"].(float64)), Height: int(m["height"].(float64))}
}

func main() {
	t0 := time.Now()
	out := M{"measured_at": time.Now().UTC().Format("2006-01-02T15:04:05.000Z"), "language": "go", "url": targetURL}
	pw, err := playwright.Run()
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()

	// 1. Plain: headless Chrome on the plan's own exit, straight to the page.
	started := time.Now()
	plain := session(pw, "chrome", M{"headless": "new"})
	ctx, _ := plain.NewContext()
	page, _ := ctx.NewPage()
	res, _ := goTo(page, targetURL)
	out["plain"] = look(page, res, started)
	plain.Close()

	// 2. Reach a protected page. A run takes minutes: the first answer is usually 202, then poll the run.
	run := call("POST", api+"/v1/tools/reach-page", M{"url": targetURL, "country": "us", "max_attempts": 6, "expect": M{"text": "desk lamp"}})
	for run["status"] == "running" || run["status"] == "queued" {
		run = call("GET", api+"/v1/tools/runs/"+run["run_id"].(string)+"?wait=50", nil)
	}
	r := obj(run["result"])
	reuse := obj(r["reuse"])
	ok, _ := r["ok"].(bool)
	attempts := []M{}
	for _, e := range func() []any { a, _ := r["attempts"].([]any); return a }() {
		a := obj(e)
		attempts = append(attempts, M{"recipe": a["recipe"], "outcome": a["outcome"], "where": a["where"], "http_status": a["http_status"], "block": obj(a["block"])["vendor"], "seconds": a["seconds"]})
	}
	var first any
	if order, _ := r["order"].([]any); len(order) > 0 {
		first = order[0]
	}
	cookies := 0
	if c, _ := obj(r["cookies"])["cookies"].([]any); c != nil {
		cookies = len(c)
	}
	out["reach"] = M{"ok": ok, "learned": r["learned"], "tried_first": first, "attempts": attempts, "winner": obj(r["strategy_used"])["recipe"],
		"engine": reuse["browser"], "seconds": r["seconds"], "resi_mb": r["resi_mb"], "cookies": cookies,
		"has_ua_override": reuse["user_agent_override"] != nil, "expires_at": reuse["expires_at"]}

	// 3. Reuse: the same browser, launch options and sticky residential IP (the proxy token), the run's cookies,
	//    and, for Chromium setups, its context options and browser identity. Valid while that IP lives.
	//    The sticky exit can fail a connection now and then (a TLS or tunnel error page): then try once more on the same IP.
	if ok && reuse != nil {
		engine := reuse["browser"].(string)
		state, _ := os.CreateTemp("", "reach-*.json")
		json.NewEncoder(state).Encode(r["cookies"])
		state.Close()
		defer os.Remove(state.Name())
		failed := []M{}
		for n := 1; n <= 2; n++ {
			started = time.Now()
			own := session(pw, engine, reuse["launch"])
			// Chromium setups hand back their context options (locale, timezone, screen); Camoufox makes its own from the IP.
			c := obj(reuse["context"])
			opts := playwright.BrowserNewContextOptions{StorageStatePath: playwright.String(state.Name())}
			if v, ok := c["locale"].(string); ok {
				opts.Locale = playwright.String(v)
			}
			if v, ok := c["timezoneId"].(string); ok {
				opts.TimezoneId = playwright.String(v)
			}
			if v, ok := c["userAgent"].(string); ok {
				opts.UserAgent = playwright.String(v)
			}
			if c["viewport"] != nil {
				opts.Viewport = size(c["viewport"])
			}
			if c["screen"] != nil {
				opts.Screen = size(c["screen"])
			}
			if v, ok := c["deviceScaleFactor"].(float64); ok {
				opts.DeviceScaleFactor = playwright.Float(v)
			}
			if v, ok := c["isMobile"].(bool); ok {
				opts.IsMobile = playwright.Bool(v)
			}
			if v, ok := c["hasTouch"].(bool); ok {
				opts.HasTouch = playwright.Bool(v)
			}
			context, err := own.NewContext(opts)
			if err != nil {
				log.Fatal(err)
			}
			page, _ := context.NewPage()
			if ua := obj(reuse["user_agent_override"]); ua != nil {
				cdp, _ := context.NewCDPSession(page)
				cdp.Send("Emulation.setUserAgentOverride", ua)
			}
			res, errText := goTo(page, r["final_url"].(string))
			seen := look(page, res, started)
			seen["browser"], seen["try"], seen["error"] = engine, n, errText
			own.Close()
			if (seen["http_status"] == 200 && seen["text_chars"].(int) > 1500) || n == 2 {
				out["reuse"] = seen
				break
			}
			failed = append(failed, seen)
		}
		out["reuse_failed"] = failed
	}
	out["total_s"] = math.Round(time.Since(t0).Seconds())
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	enc.Encode(out)
	fmt.Print(buf.String())
}
