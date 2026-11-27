// Go 1.22, standard library only.
// env: CDPFLEET_API_KEY (a shared plan), COMMUNITY_API_KEY (the free Community plan),
//      CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

const starter = "https://starter.cdpfleet.com"
const api = "https://cdpfleet.com"

var proxy = os.Getenv("PROXY_URL")
var t0 = time.Now()

func at() float64 { return math.Round(time.Since(t0).Seconds()*10) / 10 }

type answer struct {
	Status     int     `json:"status"`
	Error      *string `json:"error"`
	RetryAfter *string `json:"retry_after"`
	InUse      *int    `json:"in_use,omitempty"`
	SessionID  string  `json:"-"`
}

// One launch request; the answer is all we look at (nobody connects, so the session is ended right after).
func launch(key string, body map[string]any) answer {
	body["headless"], body["record"] = true, false
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", starter+"/chromium/session", bytes.NewReader(b))
	req.Header.Set("x-api-key", key)
	req.Header.Set("content-type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	var j struct {
		Error     *string `json:"error"`
		InUse     *int    `json:"in_use"`
		SessionID string  `json:"sessionId"`
	}
	json.NewDecoder(res.Body).Decode(&j)
	a := answer{Status: res.StatusCode, Error: j.Error, InUse: j.InUse, SessionID: j.SessionID}
	if ra := res.Header.Get("retry-after"); ra != "" {
		a.RetryAfter = &ra
	}
	return a
}

func call(method, key, path string) *http.Response {
	req, _ := http.NewRequest(method, api+path, nil)
	req.Header.Set("x-api-key", key)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	return res
}

func end(key, id string) { call("DELETE", key, "/v1/me/threads/"+id).Body.Close() }

func threadsLeft(key string) int {
	res := call("GET", key, "/v1/me/threads")
	defer res.Body.Close()
	var j struct{ Threads []any }
	json.NewDecoder(res.Body).Decode(&j)
	return len(j.Threads)
}

func str(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// What a client should do with each answer.
func meaning(a answer) string {
	switch {
	case a.Status == 200:
		return "launched"
	case a.Status == 503 && strings.HasSuffix(str(a.Error), "capacity_full"):
		return "the fleet is full: wait Retry-After and try again"
	case a.Status == 429 && str(a.Error) == "threads_exceeded":
		return "your own plan is at its thread cap: end a session or wait for one"
	case a.Status == 429 && str(a.Error) == "rate_limited":
		return "too many launches a second: slow down"
	}
	return "other"
}

func seconds(p *string) time.Duration {
	n, err := strconv.ParseFloat(str(p), 64)
	if err != nil || n <= 0 {
		n = 1
	}
	return time.Duration(n * float64(time.Second))
}

func describe(a answer) map[string]any {
	return map[string]any{"status": a.Status, "error": a.Error, "retry_after": a.RetryAfter, "meaning": meaning(a)}
}

// 1. A shared plan: launch, and on a full fleet wait as Retry-After says, at most 4 tries.
func sharedPlan() map[string]any {
	key := os.Getenv("CDPFLEET_API_KEY")
	attempts := []map[string]any{}
	var last answer
	for i := 0; i < 4; i++ {
		last = launch(key, map[string]any{"proxy": proxy})
		d := describe(last)
		d["at_s"] = at()
		attempts = append(attempts, d)
		if last.Status == 200 {
			end(key, last.SessionID)
			break
		}
		if !(last.Status == 503 && last.RetryAfter != nil) {
			break
		}
		if i < 3 {
			time.Sleep(seconds(last.RetryAfter))
		}
	}
	return map[string]any{"attempts": attempts, "got_session": last.Status == 200, "threads_left": threadsLeft(key)}
}

// 2. The free Community plan, on the Community proxy (no proxy given): one launch.
func communityPlan() map[string]any {
	key := os.Getenv("COMMUNITY_API_KEY")
	a := launch(key, map[string]any{})
	if a.Status == 200 {
		end(key, a.SessionID)
	}
	d := describe(a)
	d["threads_left"] = threadsLeft(key)
	return d
}

// 3. A dedicated plan: fill its own threads, then ask for one more.
func dedicatedPlan() map[string]any {
	key := os.Getenv("CDPFLEET_DEDICATED_API_KEY")
	res := call("GET", key, "/v1/me")
	var me struct{ Subscription struct{ Threads int } }
	json.NewDecoder(res.Body).Decode(&me)
	res.Body.Close()
	threads := me.Subscription.Threads
	held := []string{}
	defer func() {
		for _, id := range held {
			end(key, id)
		}
	}()
	for len(held) < threads {
		a := launch(key, map[string]any{"proxy": proxy})
		switch {
		case a.Status == 200:
			held = append(held, a.SessionID)
		case a.Status == 429 && str(a.Error) == "rate_limited":
			time.Sleep(seconds(a.RetryAfter))
		default:
			panic(fmt.Sprintf("hold %d %s", a.Status, str(a.Error)))
		}
		time.Sleep(300 * time.Millisecond)
	}
	over := launch(key, map[string]any{"proxy": proxy})
	if over.Status == 200 {
		held = append(held, over.SessionID)
	}
	d := describe(over)
	d["in_use"] = over.InUse
	return map[string]any{"threads": threads, "held": min(len(held), threads), "over_cap": d}
}

func main() {
	out := map[string]any{"language": "go"}
	out["shared"] = sharedPlan()
	out["community"] = communityPlan()
	ded := dedicatedPlan()
	time.Sleep(3 * time.Second)
	ded["threads_left"] = threadsLeft(os.Getenv("CDPFLEET_DEDICATED_API_KEY"))
	out["dedicated"] = ded
	out["measured_at"] = time.Now().UTC().Format("2006-01-02")
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
}
