// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/quickstart).
// env: CDPFLEET_API_KEY
// Playwright's own protocol needs the client and the server on the same Playwright version. This program asks every
// browser which versions it serves, launches with and without `playwright_client`, connects with the installed client
// (1.60) and records what each connect gets: a page, or the 428 playwright_version_mismatch.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/playwright-community/playwright-go"
)

const starter = "https://starter.cdpfleet.com"
const api = "https://cdpfleet.com"

// playwright-go v0.6000.0 drives Playwright 1.60: what `playwright_client` should say.
const client = "1.60"

var key = os.Getenv("CDPFLEET_API_KEY")
var engineKeys = []string{"chrome", "edge", "brave", "opera", "whale", "yandex", "chromium", "patchright", "rebrowser", "camoufox", "firefox", "webkit"}

func must[T any](v T, err error) T {
	if err != nil {
		log.Fatal(err)
	}
	return v
}

func launch(engine string, body map[string]any) (int, map[string]any) {
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", starter+"/"+engine+"/session", bytes.NewReader(b))
	req.Header.Set("x-api-key", key)
	req.Header.Set("content-type", "application/json")
	res := must(http.DefaultClient.Do(req))
	defer res.Body.Close()
	var out map[string]any
	json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

func end(id string) {
	req, _ := http.NewRequest("DELETE", api+"/v1/me/threads/"+id, nil)
	req.Header.Set("x-api-key", key)
	if res, err := http.DefaultClient.Do(req); err == nil {
		res.Body.Close()
	}
}

var codeRe = regexp.MustCompile(`\b(4\d\d)\b`)
var errRe = regexp.MustCompile(`playwright_version_mismatch|unsupported_playwright_version`)
var wsRe = regexp.MustCompile(`wss://\S+ `)

// 2. Launch, connect with the installed client, load a page, end the session.
func attempt(pw *playwright.Playwright, label, engine string, sent map[string]any) map[string]any {
	status, body := launch(engine, sent)
	out := map[string]any{"label": label, "engine": engine, "sent": sent, "launch_status": status, "error": body["error"],
		"playwright_version": body["playwright_version"], "connect": nil}
	if status != 200 {
		out["supported"] = body["supported"]
		time.Sleep(700 * time.Millisecond)
		return out
	}
	cdp := sent["cdp"] == true
	via := "playwright"
	if cdp {
		via = "cdp"
	}
	kind := pw.Chromium
	if engine == "firefox" || engine == "camoufox" {
		kind = pw.Firefox
	}
	headers := map[string]string{"x-api-key": key}
	var browser playwright.Browser
	var err error
	if cdp {
		browser, err = pw.Chromium.ConnectOverCDP(body["cdpUrl"].(string), playwright.BrowserTypeConnectOverCDPOptions{Headers: headers})
	} else {
		browser, err = kind.Connect(body["wsUrl"].(string), playwright.BrowserTypeConnectOptions{Headers: headers, Timeout: playwright.Float(60000)})
	}
	if err == nil {
		page := must(browser.NewPage())
		if _, err = page.Goto("https://example.com/", playwright.PageGotoOptions{Timeout: playwright.Float(45000)}); err == nil {
			out["connect"] = map[string]any{"ok": true, "via": via, "title": must(page.Title())}
		}
		browser.Close()
	}
	if err != nil {
		m := strings.SplitN(err.Error(), "\n", 2)[0]
		c := map[string]any{"ok": false, "via": via, "status": nil, "error": nil}
		if g := codeRe.FindStringSubmatch(m); g != nil {
			c["status"], _ = strconv.Atoi(g[1])
		}
		if e := errRe.FindString(m); e != "" {
			c["error"] = e
		}
		m = wsRe.ReplaceAllString(m, "")
		if len(m) > 300 {
			m = m[:300]
		}
		c["message"] = m
		out["connect"] = c
	}
	end(body["sessionId"].(string))
	time.Sleep(700 * time.Millisecond)
	return out
}

func main() {
	// 1. Which versions each browser serves: a version none of them has (1.52) is refused before a browser starts,
	//    and the refusal lists the versions that browser does have.
	engines := []map[string]any{}
	for _, e := range engineKeys {
		status, body := launch(e, map[string]any{"playwright_client": "1.52"})
		if id, ok := body["sessionId"].(string); ok {
			end(id)
		}
		supported := body["supported"]
		if supported == nil {
			supported = []any{}
		}
		engines = append(engines, map[string]any{"engine": e, "status": status, "error": body["error"], "supported": supported})
		time.Sleep(700 * time.Millisecond)
	}

	pw := must(playwright.Run(&playwright.RunOptions{SkipInstallBrowsers: true}))
	defer pw.Stop()
	label := "playwright_client " + client + " (the installed client)"
	attempts := []map[string]any{
		attempt(pw, "no playwright_client", "firefox", map[string]any{}),
		attempt(pw, "playwright_client 1.64", "firefox", map[string]any{"playwright_client": "1.64"}),
		attempt(pw, label, "firefox", map[string]any{"playwright_client": client}),
		attempt(pw, "no playwright_client", "rebrowser", map[string]any{}),
		attempt(pw, label, "rebrowser", map[string]any{"playwright_client": client}),
		// CDP isn't Playwright's own protocol: any client version connects over CDP (Chromium browsers that offer it).
		attempt(pw, "cdp: true, connect over CDP", "chrome", map[string]any{"cdp": true}),
	}
	out, _ := json.MarshalIndent(map[string]any{"measured_at": time.Now().UTC().Format(time.RFC3339), "language": "go", "client": client,
		"engines": engines, "attempts": attempts}, "", "  ")
	fmt.Println(string(out))
}
