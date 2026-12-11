// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/start).
// env: CDPFLEET_DEDICATED_API_KEY
// The three snippets a newcomer copies in their first hour, as published, timed:
//   1. /docs/start "From code": launch a browser, connect, open a page, print its title, close.
//   2. /docs/functions/screenshot: a full-page screenshot through the Functions API.
//   3. /docs/functions/scrape: a page as Markdown + links, with two CSS selectors extracted to JSON.
// The only change from the published code: the key comes from CDPFLEET_DEDICATED_API_KEY (our measuring
// account) instead of CDPFLEET_API_KEY, and each call is timed.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/playwright-community/playwright-go"
)

func ms(t0 time.Time) int64 { return time.Since(t0).Milliseconds() }

type kv struct {
	k string
	v any
}

// An ordered JSON object, so the output keys come out in the same order as the other languages.
type obj []kv

func (o obj) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, e := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, _ := json.Marshal(e.k)
		b.Write(k)
		b.WriteByte(':')
		var v bytes.Buffer
		enc := json.NewEncoder(&v)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(e.v); err != nil {
			return nil, err
		}
		b.Write(bytes.TrimRight(v.Bytes(), "\n"))
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

func post(key, url, body string) (*http.Response, []byte) {
	req, _ := http.NewRequest("POST", url, strings.NewReader(body))
	req.Header.Set("x-api-key", key)
	req.Header.Set("content-type", "application/json")
	res, err := (&http.Client{Timeout: 30 * time.Second}).Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	if res.StatusCode != http.StatusOK {
		log.Fatalf("%s %s", res.Status, data)
	}
	return res, data
}

func main() {
	key := os.Getenv("CDPFLEET_DEDICATED_API_KEY")
	measuredAt := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")

	// 1. /docs/start — launch, connect, open, title, close
	t0 := time.Now()
	body := `{
	  "headless": "new"
	}`
	req, _ := http.NewRequest("POST", "https://starter.cdpfleet.com/chromium/session", strings.NewReader(body))
	req.Header.Set("x-api-key", key)
	req.Header.Set("content-type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(res.Body)
		log.Fatalf("launch failed: %s %s", res.Status, msg)
	}
	var session struct {
		WsURL string `json:"wsUrl"`
	}
	if err := json.NewDecoder(res.Body).Decode(&session); err != nil {
		log.Fatal(err)
	}
	launch := ms(t0)

	opts := &playwright.RunOptions{SkipInstallBrowsers: true}
	if err := playwright.Install(opts); err != nil {
		log.Fatal(err)
	}
	pw, err := playwright.Run(opts)
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()
	t0 = time.Now()
	browser, err := pw.Chromium.Connect(session.WsURL, playwright.BrowserTypeConnectOptions{
		Headers: map[string]string{"x-api-key": key},
	})
	if err != nil {
		log.Fatal(err)
	}
	connect := ms(t0)
	t0 = time.Now()
	page, err := browser.NewPage()
	if err != nil {
		log.Fatal(err)
	}
	if _, err := page.Goto("https://example.com"); err != nil {
		log.Fatal(err)
	}
	gotoMs := ms(t0)
	title, _ := page.Title()
	t0 = time.Now()
	browser.Close() // ends the session and stops billing
	closeMs := ms(t0)
	firstPage := launch + connect + gotoMs + closeMs

	// 2. /docs/functions/screenshot
	t0 = time.Now()
	shotRes, png := post(key, "https://cdpfleet.com/v1/functions/screenshot", `{"url": "https://example.com/", "country": "de", "full_page": true}`)
	shotMs := ms(t0)

	// 3. /docs/functions/scrape
	t0 = time.Now()
	_, raw := post(key, "https://cdpfleet.com/v1/functions/scrape", `{
	  "url": "https://books.toscrape.com/",
	  "formats": ["markdown", "links"],
	  "extract": {
	    "title": "h1",
	    "prices": {"selector": ".price_color", "all": true}
	  }
	}`)
	scrapeMs := ms(t0)
	var data struct {
		Markdown string   `json:"markdown"`
		Links    []json.RawMessage `json:"links"`
		Extract  struct {
			Title  *string  `json:"title"`
			Prices []string `json:"prices"`
		} `json:"extract"`
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		log.Fatal(err)
	}
	var firstPrice any
	if len(data.Extract.Prices) > 0 {
		firstPrice = data.Extract.Prices[0]
	}

	out := obj{
		{"measured_at", measuredAt},
		{"language", "go"},
		{"title", title},
		{"screenshot", obj{
			{"status", shotRes.StatusCode},
			{"content_type", shotRes.Header.Get("content-type")},
			{"bytes", len(png)},
			{"png", len(png) > 4 && string(png[1:4]) == "PNG"},
		}},
		{"scrape", obj{
			{"status", 200},
			{"title", data.Extract.Title},
			{"prices", len(data.Extract.Prices)},
			{"first_price", firstPrice},
			{"markdown_chars", len([]rune(data.Markdown))},
			{"links", len(data.Links)},
		}},
		{"timings", obj{
			{"launch_ms", launch},
			{"connect_ms", connect},
			{"goto_ms", gotoMs},
			{"close_ms", closeMs},
			{"first_page_ms", firstPage},
			{"screenshot_ms", shotMs},
			{"scrape_ms", scrapeMs},
			{"total_ms", firstPage + shotMs + scrapeMs},
		}},
	}
	b, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(string(b))
}
