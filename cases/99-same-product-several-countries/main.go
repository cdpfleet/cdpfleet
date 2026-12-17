// Go 1.22, standard library only. env: CDPFLEET_API_KEY
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"
)

const api = "https://cdpfleet.com"

var key = os.Getenv("CDPFLEET_API_KEY")
var countries = []string{"de", "jp", "br", "in", "tr"}

type pageSpec struct {
	Kind, Tool, URL string
	Selector        *string
}

func ptr(s string) *string { return &s }

var pagesToCheck = []pageSpec{
	{"subscription plans", "price", "https://help.netflix.com/en/node/24926", ptr("h3 + ul > li")},
	{"international retailer", "price", "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition", nil},
	{"software pricing", "price", "https://www.jetbrains.com/idea/buy/", ptr(`[data-test="product-price"]`)},
	{"streaming plans (one country)", "access", "https://www.hulu.com/welcome", nil},
}

const livePage = "software pricing"
const liveCountry = "jp" // the result row reproduced in a live tab

var client = &http.Client{Timeout: 120 * time.Second}

type obj = map[string]any

func call(method, path string, body any) (int, obj) {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, api+path, rd)
	req.Header.Set("x-api-key", key)
	if body != nil {
		req.Header.Set("content-type", "application/json")
	}
	res, err := client.Do(req)
	if err != nil {
		return 0, obj{"error": err.Error()}
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	j := obj{}
	if json.Unmarshal(raw, &j) != nil {
		j = obj{}
	}
	return res.StatusCode, j
}

func str(o obj, k string) string {
	s, _ := o[k].(string)
	return s
}

// One country in one check, the way the tool page runs it: start it, then read it until it is done.
func checkOne(p pageSpec, cc string) obj {
	body := obj{"url": p.URL, "countries": []string{cc}, "max_wait": 60, "wait": 50}
	if p.Selector != nil {
		body["selector"] = *p.Selector
	}
	status, j := call("POST", "/v1/tools/"+p.Tool+"-check", body)
	if status != 200 && status != 202 {
		e := str(j, "error")
		if e == "" {
			e = fmt.Sprintf("http_%d", status)
		}
		return obj{"country": cc, "state": "done", "error": e, "message": j["message"]}
	}
	for str(j, "status") == "running" {
		_, j = call("GET", "/v1/tools/checks/"+str(j, "check_id")+"?wait=50", nil)
	}
	results, _ := j["results"].(obj)
	row, _ := results[cc].(obj)
	if row == nil {
		row = obj{"country": cc, "state": "done", "error": "no_result"}
	}
	delete(row, "call_id")        // ids of our own calls, not part of what the country saw
	delete(row, "screenshot_url") // a link that needs no key: never publish it
	return row
}

func main() {
	pages := []obj{}
	var source obj
	var sourcePage pageSpec
	for _, p := range pagesToCheck { // one page, one country at a time: one browser on each site at any moment
		results := obj{}
		for _, cc := range countries {
			row := checkOne(p, cc)
			// A country's exit can be down for a minute (country_unavailable): wait and try again. A timeout is retried at once.
			for retry := 0; retry < 2 && str(row, "error") != "" && row["http_status"] == nil; retry++ {
				if str(row, "error") == "country_unavailable" {
					time.Sleep(30 * time.Second)
				}
				row = checkOne(p, cc)
			}
			results[cc] = row
		}
		po := obj{"kind": p.Kind, "tool": p.Tool, "url": p.URL, "selector": p.Selector, "results": results}
		pages = append(pages, po)
		if p.Kind == livePage {
			source, sourcePage = po, p
		}
	}

	// The "Live tab" button under one result row: a remote tab on that row's final URL, in that country.
	row := source["results"].(obj)[liveCountry].(obj)
	live := obj{"page": livePage, "country": liveCountry, "row_price": row["price"], "row_final_url": row["final_url"]}
	target := str(row, "final_url")
	if target == "" {
		target = sourcePage.URL
	}
	openStatus, opened := call("POST", "/v1/functions/livetab", obj{"url": target, "country": liveCountry, "max_duration": 180, "idle_timeout": 120})
	live["open_status"] = openStatus
	live["live_url_host"] = nil
	if u, err := url.Parse(str(opened, "live_url")); err == nil && u.Host != "" {
		live["live_url_host"] = u.Host // the link itself controls the tab: not printed
	}
	if id := str(opened, "livetab_id"); id != "" {
		tab := obj{}
		for i := 0; i < 20; i++ {
			_, tab = call("GET", "/v1/functions/livetab/"+id, nil)
			if str(tab, "title") != "" && str(tab, "url") != "" && str(tab, "url") != "about:blank" {
				break
			}
			time.Sleep(3 * time.Second)
		}
		live["tab"] = obj{"status": tab["status"], "url": tab["url"], "title": tab["title"]}
		closeStatus, _ := call("DELETE", "/v1/functions/livetab/"+id, nil)
		live["close_status"] = closeStatus
	}
	// The row's "Code" button: the same page in the same country as one scrape call, reading the same selector.
	codeStatus, code := call("POST", "/v1/functions/scrape", obj{
		"url": sourcePage.URL, "country": liveCountry, "formats": []string{"screenshot"},
		"extract": obj{"title": "title", "price": sourcePage.Selector}, "max_wait": 60,
	})
	ex, _ := code["extract"].(obj)
	live["code"] = obj{"status": codeStatus, "http_status": code["status"], "final_url": code["url"], "price_text": ex["price"], "title": ex["title"]}

	out := obj{"measured_at": time.Now().Format("2006-01-02"), "countries": countries, "pages": pages, "live": live}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	enc.Encode(out)
	fmt.Print(buf.String())
}
