// Go 1.22, standard library only. env: CDPFLEET_API_KEY (a paid plan: monitors aren't on Community)
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strings"
	"time"
)

const api = "https://cdpfleet.com"
const livePage = "https://api.coinbase.com/v2/prices/BTC-USD/spot" // a public price that moves every few seconds
const maxRuns = 4                                                  // checks to trigger at most in the live part while waiting for a change

var key = os.Getenv("CDPFLEET_API_KEY")
var client = &http.Client{Timeout: 120 * time.Second}

type M = map[string]any

// call sends a request with the API key and returns the status and the decoded JSON body.
func call(method, path string, body any) (int, M) {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, api+path, rd)
	if err != nil {
		panic(err)
	}
	req.Header.Set("x-api-key", key)
	if body != nil {
		req.Header.Set("content-type", "application/json")
	}
	res, err := client.Do(req)
	if err != nil {
		panic(err) // not log.Fatal: the deferred DELETE must still run
	}
	defer res.Body.Close()
	var out M
	_ = json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

func ms(iso string) float64 {
	t, err := time.Parse(time.RFC3339Nano, iso)
	if err != nil {
		panic(err)
	}
	return float64(t.UnixMilli())
}

func r1(x float64) float64 { return math.Round(x*10) / 10 }

func list(v any) []any {
	if l, ok := v.([]any); ok {
		return l
	}
	return nil
}

// allChanges returns every change a monitor recorded, oldest first (the API pages newest first, 200 at a time).
func allChanges(id string) []M {
	var out []M
	cursor := ""
	for {
		q := "?limit=200"
		if cursor != "" {
			q += "&cursor=" + url.QueryEscape(cursor)
		}
		_, page := call("GET", "/v1/monitors/"+id+"/changes"+q, nil)
		ch := list(page["changes"])
		for _, c := range ch {
			out = append(out, c.(M))
		}
		if len(ch) < 200 {
			for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
				out[i], out[j] = out[j], out[i]
			}
			return out
		}
		cursor, _ = page["next_cursor"].(string)
	}
}

// added returns the lines a change added, on one line: what the page said after it.
func added(preview string) string {
	var lines []string
	for _, l := range strings.Split(preview, "\n") {
		if strings.HasPrefix(l, "+") && !strings.HasPrefix(l, "+++") {
			lines = append(lines, strings.TrimSpace(l[1:]))
		}
	}
	s := []rune(strings.Join(lines, " | "))
	if len(s) > 120 {
		s = s[:120]
	}
	return string(s)
}

func change(c M) M {
	return M{"at": c["at"], "added": added(c["preview"].(string))}
}

func main() {
	out := M{}

	// 1. The report: every monitor on the account, what it checked and what it caught.
	_, mres := call("GET", "/v1/monitors", nil)
	monitors := list(mres["monitors"])
	report := []M{}
	created := []string{}
	for _, mv := range monitors {
		m := mv.(M)
		changes := allChanges(m["monitor_id"].(string))
		perDay := M{}
		for _, c := range changes {
			d := c["at"].(string)[:10]
			n, _ := perDay[d].(int)
			perDay[d] = n + 1
		}
		hours := (ms(m["last_run_at"].(string)) - ms(m["created_at"].(string))) / 3600000
		entry := M{
			"url": m["url"], "selector": m["selector"], "every": m["every"], "created_at": m["created_at"],
			"hours_watched": r1(hours), "checks": m["checks"], "changes": m["changes"], "changes_listed": len(changes),
			"changes_per_day": perDay, "last_status": m["last_status"], "last_error": m["last_error"],
			"first_change": nil, "last_change": nil,
		}
		if len(changes) > 0 {
			entry["first_change"] = change(changes[0])
			entry["last_change"] = change(changes[len(changes)-1])
		}
		report = append(report, entry)
		created = append(created, m["created_at"].(string))
	}
	week := M{"monitors": report}

	// What the checks cost: each one is a function:scrape session in the account's history.
	if len(monitors) > 0 {
		sort.Strings(created)
		from := created[0]
		// up to a minute after the monitors' latest check, so checks run by hand afterwards don't count
		latest := 0.0
		for _, mv := range monitors {
			latest = math.Max(latest, ms(mv.(M)["last_run_at"].(string)))
		}
		to := time.UnixMilli(int64(latest) + 60000).UTC().Format(time.RFC3339Nano)
		var sessions []M
		for {
			_, res := call("GET", "/v1/me/sessions?from="+url.QueryEscape(from)+"&to="+url.QueryEscape(to)+"&limit=1000", nil)
			page := list(res["sessions"])
			for _, s := range page {
				sessions = append(sessions, s.(M))
			}
			if len(page) < 1000 {
				break
			}
			to = page[len(page)-1].(M)["started_at"].(string) // newest first: continue before the oldest one
		}
		ends := M{}
		var threadSeconds float64
		n := 0
		for _, s := range sessions {
			end, _ := s["ended_at"].(string)
			if s["engine"] != "function:scrape" || end == "" {
				continue
			}
			n++
			r := s["end_reason"].(string)
			c, _ := ends[r].(int)
			ends[r] = c + 1
			threadSeconds += (ms(end) - ms(s["started_at"].(string))) / 1000 * s["weight"].(float64)
		}
		var perCheck any
		if n > 0 {
			perCheck = r1(threadSeconds / float64(n))
		}
		week["billing"] = M{"from": from, "scrape_sessions": n, "end_reasons": ends,
			"thread_seconds": math.Round(threadSeconds), "thread_seconds_per_check": perCheck}
	}
	out["week"] = week

	// 2. Live: a fresh monitor on a page that moves, checked by hand until it reports a change, then deleted.
	status, cr := call("POST", "/v1/monitors", M{"url": livePage, "format": "text", "every": "1h"})
	id, _ := cr["monitor_id"].(string)
	live := M{"create_status": status}
	runs := []M{}
	func() {
		defer func() {
			ds, _ := call("DELETE", "/v1/monitors/"+id, nil)
			gs, _ := call("GET", "/v1/monitors/"+id, nil)
			live["deleted"] = M{"status": ds, "get_after": gs}
		}()
		for n := 1; n <= maxRuns; n++ {
			_, b := call("GET", "/v1/monitors/"+id, nil)
			before := b["checks"]
			rs, _ := call("POST", "/v1/monitors/"+id+"/run", nil)
			t0 := time.Now()
			var m M
			for {
				time.Sleep(500 * time.Millisecond)
				_, m = call("GET", "/v1/monitors/"+id, nil)
				if m["checks"] != before || time.Since(t0) > 90*time.Second {
					break
				}
			}
			runs = append(runs, M{"n": n, "run_status": rs, "status": m["last_status"], "error": m["last_error"], "seconds": r1(time.Since(t0).Seconds())})
			if m["last_status"] == "changed" {
				break
			}
			time.Sleep(5 * time.Second)
		}
		changes := allChanges(id)
		live["changes"] = len(changes)
		live["change_added"] = nil
		if len(changes) > 0 {
			live["change_added"] = regexp.MustCompile(`[0-9]`).ReplaceAllString(added(changes[0]["preview"].(string)), "0") // the price itself varies
		}
	}()
	live["runs"] = runs
	out["live"] = live

	out["measured_at"] = time.Now().UTC().Format("2006-01-02")
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	if err := enc.Encode(out); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
