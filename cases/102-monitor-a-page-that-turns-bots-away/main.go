// Go 1.21+ (standard library only). env: CDPFLEET_DEDICATED_API_KEY (Best coverage comes with dedicated plans of 2+ threads)
// The same marketplace search watched by two monitors, one after the other:
//  1. a plain monitor: each check reads the page with a plain browser of the Functions service;
//  2. a monitor with Best coverage ("browser": "best"): each check reaches the page through real browser setups on
//     residential IPs first, and says in last_coverage which setup got through, on which attempt.
//
// A new monitor checks right away; the program waits for that first check, prints it, and deletes the monitor.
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
	"time"
)

const (
	api       = "https://cdpfleet.com"
	targetURL = "https://www.etsy.com/search?q=desk%20lamp"
)

var key = os.Getenv("CDPFLEET_DEDICATED_API_KEY")

type attempt struct {
	Recipe  string `json:"recipe"`
	Outcome string `json:"outcome"`
}

type coverage struct {
	Recipe     string    `json:"recipe"`
	Name       string    `json:"name"`
	Attempt    int       `json:"attempt"`
	TriedFirst *string   `json:"tried_first"`
	Learned    bool      `json:"learned"`
	Attempts   []attempt `json:"attempts"`
}

type monitor struct {
	MonitorID    string    `json:"monitor_id"`
	Checks       int       `json:"checks"`
	LastStatus   *string   `json:"last_status"`
	LastError    *string   `json:"last_error"`
	LastCoverage *coverage `json:"last_coverage"`
}

type check struct {
	Status   *string   `json:"status"`
	Error    *string   `json:"error"`
	Seconds  int       `json:"seconds"`
	Coverage *coverage `json:"coverage,omitempty"`
}

func call(method, path string, body any, into any) error {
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
	res, err := (&http.Client{Timeout: 120 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 400 {
		return fmt.Errorf("%s %s: %d %s", method, path, res.StatusCode, raw)
	}
	if into != nil {
		return json.Unmarshal(raw, into)
	}
	return nil
}

// Create a monitor, wait for its first check (every 10 s, up to 20 minutes), delete it. → what the check said
func firstCheck(body map[string]any) check {
	started := time.Now()
	var m monitor
	if err := call("POST", "/v1/monitors", body, &m); err != nil {
		log.Fatal(err)
	}
	id := m.MonitorID
	defer func() {
		if err := call("DELETE", "/v1/monitors/"+id, nil, nil); err != nil {
			log.Print(err)
		}
	}()
	for m.Checks == 0 && time.Since(started) < 20*time.Minute {
		time.Sleep(10 * time.Second)
		if err := call("GET", "/v1/monitors/"+id, nil, &m); err != nil {
			log.Fatal(err)
		}
	}
	return check{Status: m.LastStatus, Error: m.LastError, Seconds: int(math.Round(time.Since(started).Seconds())), Coverage: m.LastCoverage}
}

func main() {
	t0 := time.Now()
	watch := map[string]any{"url": targetURL, "format": "text", "every": "1h"}
	out := map[string]any{"measured_at": time.Now().UTC().Format(time.RFC3339Nano), "language": "go", "url": targetURL}
	out["plain"] = firstCheck(watch)
	best := map[string]any{"browser": "best"}
	for k, v := range watch {
		best[k] = v
	}
	out["best"] = firstCheck(best)
	out["total_s"] = int(math.Round(time.Since(t0).Seconds()))
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
}
