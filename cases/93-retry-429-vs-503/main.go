// Go 1.22, standard library only.
// env: CDPFLEET_DEDICATED_API_KEY (a dedicated plan), PROXY_URL
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"math/rand"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"
)

const starter = "https://starter.cdpfleet.com"
const api = "https://cdpfleet.com"

var key = os.Getenv("CDPFLEET_DEDICATED_API_KEY")
var proxy = os.Getenv("PROXY_URL")
var t0 = time.Now()

func at() float64 { return math.Round(time.Since(t0).Seconds()*10) / 10 }

type attempt struct {
	AtS        float64 `json:"at_s"`
	Status     int     `json:"status"`
	Error      *string `json:"error"`
	RetryAfter *string `json:"retry_after"`
	Decision   string  `json:"decision,omitempty"`
}

type result struct {
	SessionID *string   `json:"session_id"`
	Attempts  []attempt `json:"attempts"`
}

// One launch request. Nobody connects in this case, so a launched session is ended by the caller.
func launchOnce(body map[string]any, k string) (int, *string, *string, *string) {
	full := map[string]any{"headless": true, "record": false, "proxy": proxy}
	for name, v := range body {
		full[name] = v
	}
	b, _ := json.Marshal(full)
	req, _ := http.NewRequest("POST", starter+"/chromium/session", bytes.NewReader(b))
	req.Header.Set("x-api-key", k)
	req.Header.Set("content-type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	var j struct {
		Error     *string `json:"error"`
		SessionID *string `json:"sessionId"`
	}
	json.NewDecoder(res.Body).Decode(&j)
	var ra *string
	if v := res.Header.Get("retry-after"); v != "" {
		ra = &v
	}
	return res.StatusCode, j.Error, ra, j.SessionID
}

// The retry client.
//
//	429 (your own limit: threads, launch rate, quotas) -> wait exactly Retry-After, then try again.
//	503 (the fleet is busy or full)                    -> wait Retry-After, doubling per try, plus up to 20 % jitter.
//	anything else that isn't 200 (400, 401, 403, 402)  -> don't retry: the same request gets the same answer.
//	Give up when the next wait would end past the deadline.
func launchWithRetry(body map[string]any, k string, deadlineS float64) result {
	start := time.Now()
	out := result{Attempts: []attempt{}}
	for n := 1; ; n++ {
		status, errCode, ra, sid := launchOnce(body, k)
		a := attempt{AtS: at(), Status: status, Error: errCode, RetryAfter: ra}
		if status == 200 {
			out.Attempts = append(out.Attempts, a)
			out.SessionID = sid
			return out
		}
		raS := 0.0
		if ra != nil {
			raS, _ = strconv.ParseFloat(*ra, 64)
		}
		var wait float64
		switch {
		case status == 429 && raS > 0:
			wait = raS
		case status == 503:
			base := raS
			if base <= 0 {
				base = 5
			}
			wait = math.Min(base*math.Pow(2, float64(n-1)), 60) * (1 + rand.Float64()*0.2)
		default:
			a.Decision = "give up: not retryable"
			out.Attempts = append(out.Attempts, a)
			return out
		}
		if time.Since(start).Seconds()+wait > deadlineS {
			a.Decision = "give up: deadline"
			out.Attempts = append(out.Attempts, a)
			return out
		}
		a.Decision = fmt.Sprintf("wait %.1f s", wait)
		out.Attempts = append(out.Attempts, a)
		time.Sleep(time.Duration(wait * float64(time.Second)))
	}
}

func call(method, path string) *http.Response {
	req, _ := http.NewRequest(method, api+path, nil)
	req.Header.Set("x-api-key", key)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	return res
}

func end(id string) { call("DELETE", "/v1/me/threads/"+id).Body.Close() }

func main() {
	out := map[string]any{"language": "go"}
	var me struct {
		Subscription struct {
			Threads int `json:"threads"`
		} `json:"subscription"`
	}
	res := call("GET", "/v1/me")
	json.NewDecoder(res.Body).Decode(&me)
	res.Body.Close()
	out["threads"] = me.Subscription.Threads

	var mu sync.Mutex
	held := []string{}
	func() {
		defer func() {
			for _, id := range held {
				end(id)
			}
			held = nil
		}()
		// 1. Use every thread of the plan.
		for len(held) < me.Subscription.Threads {
			r := launchWithRetry(map[string]any{}, key, 30)
			if r.SessionID == nil {
				log.Fatalf("could not fill: %+v", r.Attempts[len(r.Attempts)-1])
			}
			held = append(held, *r.SessionID)
		}
		out["filled"] = len(held)

		// 2. With every thread busy and nothing about to end, a short deadline makes the client give up.
		short := launchWithRetry(map[string]any{}, key, 2.5)
		if short.SessionID != nil {
			held = append(held, *short.SessionID)
		}
		out["deadline"] = map[string]any{"deadline_s": 2.5, "attempts": short.Attempts, "got_session": short.SessionID != nil}

		// 3. Another job finishes 3.5 s from now and frees a thread; meanwhile one more launch retries.
		var wg sync.WaitGroup
		wg.Add(1)
		go func() {
			defer wg.Done()
			time.Sleep(3500 * time.Millisecond)
			mu.Lock()
			id := held[0]
			held = held[1:]
			mu.Unlock()
			end(id)
			mu.Lock()
			out["freed_at_s"] = at()
			mu.Unlock()
		}()
		extra := launchWithRetry(map[string]any{}, key, 30)
		wg.Wait()
		if extra.SessionID != nil {
			held = append(held, *extra.SessionID)
		}
		out["extra"] = map[string]any{"attempts": extra.Attempts, "got_session": extra.SessionID != nil}
	}()

	// 4. Answers that a retry can't fix: a bad option and a bad key, each tried once.
	badOption := launchWithRetry(map[string]any{"memory": 5}, key, 30)
	badKey := launchWithRetry(map[string]any{}, "cdpfleet_not_a_real_key", 30)
	for _, r := range []result{badOption, badKey} {
		if r.SessionID != nil {
			end(*r.SessionID)
		}
	}
	out["bad_option"], out["bad_key"] = badOption, badKey

	time.Sleep(3 * time.Second)
	var left struct {
		Threads []any `json:"threads"`
	}
	res = call("GET", "/v1/me/threads")
	json.NewDecoder(res.Body).Decode(&left)
	res.Body.Close()
	out["threads_left"] = len(left.Threads)
	out["measured_at"] = time.Now().UTC().Format("2006-01-02")
	b, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(b))
}
