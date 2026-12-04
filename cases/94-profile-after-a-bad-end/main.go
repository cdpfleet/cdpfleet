// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/quickstart).
// env: CDPFLEET_DEDICATED_API_KEY, PROXY_URL
package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/playwright-community/playwright-go"
)

const site = "https://httpbin.org/html"

// A login cookie (with an expiry, as "Remember me" sets) and a localStorage value, both tagged.
const writeJS = `(tag) => { document.cookie = 'login=' + tag + '; max-age=2592000; path=/'; localStorage.setItem('cart', tag); }`
const readJS = `() => ({ cookie: (document.cookie.match(/(?:^|; )login=([^;]+)/) || [])[1] ?? null, local: localStorage.getItem('cart') })`

// The ways a session ends, in order. Each launch first reads what the previous end left, then writes its own values.
type End struct {
	End, How   string
	Cdp        bool
	Idle       string
	CrashAfter int
}

var ends = []End{
	{End: "close", How: "browser.close()"},
	{End: "idle", How: "inactivity_timeout 20 s", Idle: "20s"},
	{End: "kill", How: "DELETE /v1/me/threads/{id}"},
	{End: "crash_now", How: "browser crash right after the write", Cdp: true},
	{End: "crash_after_35s", How: "browser crash 35 s after the write", Cdp: true, CrashAfter: 35},
}

var key = os.Getenv("CDPFLEET_DEDICATED_API_KEY")
var name = "case94-go-" + randomHex(4) // one profile per run

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

type Found struct {
	Cookie *string `json:"cookie"`
	Local  *string `json:"local"`
}

type Saved struct {
	Version   int     `json:"version"`
	Bytes     int64   `json:"bytes"`
	LastError *string `json:"last_error"`
	SaveS     float64 `json:"save_s"`
}

type Row struct {
	End             string  `json:"end"`
	How             string  `json:"how"`
	FoundAtStart    *Found  `json:"found_at_start"`
	ExpectedAtStart string  `json:"expected_at_start"`
	KillStatus      *int    `json:"kill_status,omitempty"`
	Saved           *Saved  `json:"saved"`
	EndReason       *string `json:"end_reason"`
	CameBack        *Found  `json:"came_back"`
}

type Output struct {
	ProfileNamePrefix string `json:"profile_name_prefix"`
	Engine            string `json:"engine"`
	Baseline          *Saved `json:"baseline"`
	Ends              []*Row `json:"ends"`
	NodeCrash         string `json:"node_crash"`
	Deleted           bool   `json:"deleted"`
}

type Profile struct {
	Name      string  `json:"name"`
	Version   int     `json:"version"`
	Bytes     int64   `json:"bytes"`
	InUse     bool    `json:"in_use"`
	LastError *string `json:"last_error"`
}

func api(method, path string) (int, []byte) {
	req, _ := http.NewRequest(method, "https://cdpfleet.com"+path, nil)
	req.Header.Set("x-api-key", key)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, nil
	}
	defer res.Body.Close()
	var buf bytes.Buffer
	buf.ReadFrom(res.Body)
	return res.StatusCode, buf.Bytes()
}

func profileInfo() *Profile {
	_, body := api("GET", "/v1/me/profiles")
	var list struct {
		Profiles []Profile `json:"profiles"`
	}
	json.Unmarshal(body, &list)
	for _, p := range list.Profiles {
		if p.Name == name {
			return &p
		}
	}
	return nil
}

// The node saves the profile once the session's browser has exited: wait for the next version.
func waitForVersion(version int, since time.Time) *Saved {
	for i := 0; i < 90; i++ {
		if p := profileInfo(); p != nil && p.Version >= version && !p.InUse {
			return &Saved{Version: p.Version, Bytes: p.Bytes, LastError: p.LastError, SaveS: math.Round(time.Since(since).Seconds()*10) / 10}
		}
		time.Sleep(2 * time.Second)
	}
	return nil
}

func endReason(sessionID string) *string {
	for i := 0; i < 15; i++ {
		_, body := api("GET", "/v1/me/sessions?limit=50")
		var list struct {
			Sessions []struct {
				SessionID string  `json:"session_id"`
				EndReason *string `json:"end_reason"`
			} `json:"sessions"`
		}
		json.Unmarshal(body, &list)
		for _, s := range list.Sessions {
			if s.SessionID == sessionID && s.EndReason != nil {
				return s.EndReason
			}
		}
		time.Sleep(2 * time.Second)
	}
	return nil
}

type Session struct {
	ID      string
	Browser playwright.Browser
	Page    playwright.Page
}

// Launch Chrome with the profile; a just-ended session can hold the profile or the fleet can be full for a moment.
func launch(pw *playwright.Playwright, cdp bool, idle string) (*Session, error) {
	reqBody := map[string]any{"proxy": os.Getenv("PROXY_URL"), "headless": true, "profile": name}
	if cdp {
		reqBody["cdp"] = true
	}
	if idle != "" {
		reqBody["inactivity_timeout"] = idle
	}
	payload, _ := json.Marshal(reqBody)
	for attempt := 1; ; attempt++ {
		req, _ := http.NewRequest("POST", "https://starter.cdpfleet.com/chrome/session", bytes.NewReader(payload))
		req.Header.Set("x-api-key", key)
		req.Header.Set("content-type", "application/json")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			return nil, err
		}
		var b map[string]any
		json.NewDecoder(res.Body).Decode(&b)
		res.Body.Close()
		if res.StatusCode == 200 {
			headers := map[string]string{"x-api-key": key}
			var browser playwright.Browser
			if cdp {
				browser, err = pw.Chromium.ConnectOverCDP(b["cdpUrl"].(string), playwright.BrowserTypeConnectOverCDPOptions{Headers: headers})
			} else {
				browser, err = pw.Chromium.Connect(b["wsUrl"].(string), playwright.BrowserTypeConnectOptions{Headers: headers})
			}
			if err != nil {
				return nil, err
			}
			context := browser.Contexts()[0] // the profile: a NewContext() would not be saved
			var page playwright.Page
			if pages := context.Pages(); len(pages) > 0 {
				page = pages[0]
			} else if page, err = context.NewPage(); err != nil {
				return nil, err
			}
			return &Session{ID: b["sessionId"].(string), Browser: browser, Page: page}, nil
		}
		if attempt == 6 || (res.StatusCode != 409 && res.StatusCode != 429 && res.StatusCode != 503) {
			return nil, fmt.Errorf("launch %d %v", res.StatusCode, b["error"])
		}
		wait, err := strconv.Atoi(res.Header.Get("retry-after"))
		if err != nil {
			wait = 5
		}
		time.Sleep(time.Duration(wait) * time.Second)
	}
}

// Proxies drop a tunnel now and then: up to two retries.
func gotoURL(page playwright.Page, u string) error {
	var err error
	for attempt := 1; attempt <= 3; attempt++ {
		if _, err = page.Goto(u, playwright.PageGotoOptions{Timeout: playwright.Float(60000)}); err == nil {
			return nil
		}
		time.Sleep(2 * time.Second)
	}
	return err
}

func write(page playwright.Page, tag string) error {
	if err := gotoURL(page, site); err != nil {
		return err
	}
	_, err := page.Evaluate(writeJS, tag)
	return err
}

func read(page playwright.Page) (*Found, error) {
	if err := gotoURL(page, site); err != nil {
		return nil, err
	}
	v, err := page.Evaluate(readJS)
	if err != nil {
		return nil, err
	}
	raw, _ := json.Marshal(v)
	var f Found
	json.Unmarshal(raw, &f)
	return &f, nil
}

func run(pw *playwright.Playwright, out *Output) error {
	// Baseline: version 1 with tag "base", ended cleanly.
	s0, err := launch(pw, false, "")
	if err != nil {
		return err
	}
	if err := write(s0.Page, "base"); err != nil {
		return err
	}
	s0.Browser.Close()
	out.Baseline = waitForVersion(1, time.Now())

	expected := "base"
	for _, e := range ends {
		s, err := launch(pw, e.Cdp, e.Idle)
		if err != nil {
			return err
		}
		found, err := read(s.Page)
		if err != nil {
			return err
		}
		row := &Row{End: e.End, How: e.How, FoundAtStart: found, ExpectedAtStart: expected}
		if err := write(s.Page, e.End); err != nil {
			return err
		}
		before := 0
		if p := profileInfo(); p != nil {
			before = p.Version
		}
		t := time.Now()
		switch e.End {
		case "close":
			s.Browser.Close()
		case "idle":
			// Nothing more: the session ends itself 20 s after the last activity.
		case "kill":
			status, _ := api("DELETE", "/v1/me/threads/"+s.ID)
			row.KillStatus = &status
		default:
			time.Sleep(time.Duration(e.CrashAfter) * time.Second)
			if cdp, err := s.Browser.NewBrowserCDPSession(); err == nil {
				cdp.Send("Browser.crash", nil) // the browser dies before it can answer
			}
		}
		row.Saved = waitForVersion(before+1, t)
		row.EndReason = endReason(s.ID)
		s.Browser.Close()
		out.Ends = append(out.Ends, row)
		expected = e.End
	}
	// What each end left is what the next launch found; the last end's is read by one more launch.
	for i := 0; i+1 < len(out.Ends); i++ {
		out.Ends[i].CameBack = out.Ends[i+1].FoundAtStart
	}
	last, err := launch(pw, false, "")
	if err != nil {
		return err
	}
	out.Ends[len(out.Ends)-1].CameBack, err = read(last.Page)
	last.Browser.Close()
	return err
}

func main() {
	pw, err := playwright.Run()
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()
	out := &Output{ProfileNamePrefix: "case94-", Engine: "chrome", Ends: []*Row{}, NodeCrash: "not reproduced"}
	runErr := run(pw, out)
	for i := 0; i < 60; i++ {
		if p := profileInfo(); p == nil || !p.InUse {
			break
		}
		time.Sleep(2 * time.Second)
	}
	status, _ := api("DELETE", "/v1/me/profiles/"+name)
	out.Deleted = status == 200 && profileInfo() == nil
	if runErr != nil {
		log.Fatal(runErr)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.Encode(out)
}
