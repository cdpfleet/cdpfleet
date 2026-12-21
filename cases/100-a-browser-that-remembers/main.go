// go get github.com/playwright-community/playwright-go@v0.6000.0
// Driver: build playwright-core 1.60.0 from npm and set PLAYWRIGHT_DRIVER_PATH (see /docs/start).
// env: CDPFLEET_DEDICATED_API_KEY (a paid plan: private tabs come with paid plans)
// A private tab given to an AI agent and taken back:
//  1. save a private tab (a browser of ours with its own profile) and make an Agent (CDP) link for it;
//  2. the "agent" — here plain Playwright, ConnectOverCDP on the link — sets a cookie and leaves on another page;
//  3. while it drives, the owner asks for a link to watch it;
//  4. the agent lets go, the owner turns the link off;
//  5. the owner reopens the tab from code: it comes back on the agent's page, with the agent's cookie;
//  6. the tab is deleted (profile and all).
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/playwright-community/playwright-go"
)

const (
	api   = "https://cdpfleet.com"
	start = "https://httpbin.org/cookies"
	book  = "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html"
)

type M = map[string]any

var (
	key    = os.Getenv("CDPFLEET_DEDICATED_API_KEY")
	t0     = time.Now()
	client = &http.Client{Timeout: 90 * time.Second}
	steps  = []M{}
)

func at() float64 { return math.Round(time.Since(t0).Seconds()*10) / 10 }

func call(method, path string, body any) (int, M) {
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
		log.Fatal(err)
	}
	defer res.Body.Close()
	out := M{}
	data, _ := io.ReadAll(res.Body)
	_ = json.Unmarshal(data, &out)
	return res.StatusCode, out
}

func step(name string, data M) {
	data["step"] = name
	data["at_s"] = at()
	steps = append(steps, data)
}

func cookies(page playwright.Page) any {
	text, err := page.Locator("body").InnerText()
	if err != nil {
		log.Fatal(err)
	}
	var v M
	_ = json.Unmarshal([]byte(text), &v)
	return v["cookies"]
}

func findTab(id string) M {
	_, list := call("GET", "/v1/me/private-tabs", nil)
	for _, x := range list["tabs"].([]any) {
		if t := x.(M); t["id"] == id {
			return t
		}
	}
	log.Fatal("tab not found")
	return nil
}

func label(o M) any {
	if d, ok := o["driver"].(M); ok {
		return d["label"]
	}
	return nil
}

func host(u any) any {
	s, ok := u.(string)
	if !ok {
		return nil
	}
	p, _ := url.Parse(s)
	return p.Hostname()
}

func must(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	cookie := fmt.Sprintf("go-%d", time.Now().UnixMilli()) // a value only this run knows
	out := M{"measured_at": time.Now().UTC().Format("2006-01-02T15:04:05.000Z"), "language": "go"}

	// 1. A private tab and an Agent (CDP) link to it: 10 minutes of browser time, valid for an hour.
	status, created := call("POST", "/v1/me/private-tabs", M{"name": "case 100 go", "url": start})
	tab := created["tab"].(M)
	id := tab["id"].(string)
	step("save the tab", M{"status": status, "browser": tab["browser"], "start_page": tab["url"]})
	func() {
		// 6. Whatever happens, delete the tab and its profile.
		defer func() {
			status, _ := call("DELETE", "/v1/me/private-tabs/"+id, nil)
			step("delete the tab", M{"status": status})
		}()
		status, shared := call("POST", "/v1/me/private-tabs/"+id+"/shares", M{"mode": "cdp", "minutes": 10, "expires_in_hours": 1, "label": "case 100 agent"})
		link := shared["share"].(M)
		cdpURL := link["cdp_url"].(string)
		// The link is a key to the tab: print its host only.
		step("make an agent link", M{"status": status, "mode": link["mode"], "minutes": link["minutes"], "link_host": host(cdpURL)})

		pw, err := playwright.Run()
		must(err)
		defer pw.Stop()
		// 2. The agent: any CDP client given the link. Its first read of <link>/json/version opens the tab.
		t := time.Now()
		agent, err := pw.Chromium.ConnectOverCDP(cdpURL)
		must(err)
		context := agent.Contexts()[0]
		var page playwright.Page
		if pages := context.Pages(); len(pages) > 0 {
			page = pages[0]
		} else {
			page, err = context.NewPage()
			must(err)
		}
		step("agent connects", M{"connect_ms": time.Since(t).Milliseconds(), "contexts": len(agent.Contexts())})
		_, err = page.Goto("https://httpbin.org/cookies/set?case100=" + cookie)
		must(err)
		step("agent sets a cookie", M{"url": page.URL(), "cookies": cookies(page)})

		// 3. The owner watches while the agent drives.
		status, watch := call("POST", "/v1/me/private-tabs/"+id+"/watch", M{})
		step("owner asks to watch", M{"status": status, "driver": label(watch), "watch_link_host": host(watch["watch_url"])})

		_, err = page.Goto(book)
		must(err)
		title, _ := page.Title()
		price, _ := page.Locator(".price_color").First().InnerText()
		step("agent opens a book page", M{"url": page.URL(), "title": title, "price": price})
		must(agent.Close()) // the agent lets go; the tab stays open on the link's minutes until the link is turned off
		after := findTab(id)
		var saved any
		if sess, ok := after["session"].(M); ok {
			saved = sess["pages"].([]any)[int(sess["active"].(float64))].(M)["url"]
		}
		step("agent disconnects", M{"saved_page": saved, "driver": label(after)})

		// 4. The owner turns the link off, which ends the tab's browser and keeps where it was.
		status, _ = call("DELETE", "/v1/me/private-tabs/"+id+"/shares/"+link["id"].(string), nil)
		off := findTab(id)
		step("owner turns the link off", M{"status": status, "driver": label(off), "resume_url": off["resume_url"], "links_left": len(off["shares"].([]any))})

		// 5. The owner reopens it from code (what MCP open_private_tab does): the tab's launch options, a session with them.
		t = time.Now()
		_, opts := call("POST", "/v1/me/private-tabs/"+id+"/launch", M{})
		launch := M{"headless": "new"}
		for k, v := range opts["launch"].(M) { // profile, proxy
			launch[k] = v
		}
		body, _ := json.Marshal(launch)
		// The link's browser takes a moment to end after the link is turned off: until then the profile is in use (409).
		var res *http.Response
		busy := 0
		for {
			req, _ := http.NewRequest("POST", "https://starter.cdpfleet.com/"+opts["browser"].(string)+"/session", bytes.NewReader(body))
			req.Header.Set("x-api-key", key)
			req.Header.Set("content-type", "application/json")
			res, err = client.Do(req)
			must(err)
			if res.StatusCode != 409 || busy >= 30 {
				break
			}
			res.Body.Close()
			busy++
			time.Sleep(time.Second)
		}
		data, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != 200 {
			log.Fatalf("launch failed: %d %s", res.StatusCode, data)
		}
		var session struct {
			WsURL string `json:"wsUrl"`
		}
		must(json.Unmarshal(data, &session))
		owner, err := pw.Chromium.Connect(session.WsURL, playwright.BrowserTypeConnectOptions{Headers: map[string]string{"x-api-key": key}})
		must(err)
		var mine playwright.BrowserContext
		if cs := owner.Contexts(); len(cs) > 0 {
			mine = cs[0]
		} else {
			mine, err = owner.NewContext()
			must(err)
		}
		p2, err := mine.NewPage()
		must(err)
		_, err = p2.Goto(opts["url"].(string))
		must(err)
		title, _ = p2.Title()
		step("owner reopens the tab", M{"reopen_ms": time.Since(t).Milliseconds(), "profile_in_use_retries": busy, "browser": opts["browser"],
			"url": p2.URL(), "title": title, "proxy": opts["launch"].(M)["proxy"]})
		_, err = p2.Goto(start)
		must(err)
		step("owner reads the cookies", M{"cookies": cookies(p2)})
		must(owner.Close())
		call("DELETE", "/v1/me/private-tabs/"+id+"/driver", nil)
	}()
	out["steps"] = steps
	out["cookie_value"] = cookie
	out["total_s"] = at()
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	must(enc.Encode(out))
}
