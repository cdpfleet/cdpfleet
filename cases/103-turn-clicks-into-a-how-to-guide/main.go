// Go 1.22+, standard library only. env: CDPFLEET_API_KEY
// Three how-to guides from one API call each (POST /v1/tools/guide): a browser on the fleet does the steps, takes a
// picture a step with the place framed, and answers with the guide as one HTML file and a PowerPoint. The second guide
// names a link by its text where the page has several with that text; the third gives a selector instead.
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
	"regexp"
	"time"
)

type obj = map[string]any

var key = os.Getenv("CDPFLEET_API_KEY")

var guidesIn = []obj{
	{
		"url": "https://en.wikipedia.org/wiki/Web_browser", "name": "Save a Wikipedia article as a PDF",
		"steps": []obj{
			{"action": "click", "selector": "#vector-page-tools-dropdown-checkbox", "say": "Open the Tools menu"},
			{"action": "click", "text": "Download as PDF"},
			{"action": "wait", "value": 1500},
		},
	},
	{
		"url": "https://www.python.org/", "name": "Get Python for Windows",
		"steps": []obj{
			{"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
			{"action": "click", "text": "Windows"},
		},
	},
	{
		"url": "https://www.python.org/", "name": "Get Python for Windows",
		"steps": []obj{
			{"action": "click", "selector": "#downloads > a", "say": "Open Downloads"},
			{"action": "click", "selector": `p a[href="/downloads/windows/"]`, "say": `Under "Looking for Python with a different OS?", click Windows`},
			{"action": "wait", "value": 1000},
		},
	},
}

var (
	imgRe     = regexp.MustCompile(`<img\b`)
	inlineRe  = regexp.MustCompile(`src="data:image/`)
	outsideRe = regexp.MustCompile(`src="https?://`)
	slideRe   = regexp.MustCompile(`ppt/slides/slide\d+\.xml`)
)

func fetch(url string) []byte {
	r, err := http.Get(url)
	if err != nil {
		log.Fatal(err)
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		log.Fatalf("GET %s %d", url, r.StatusCode)
	}
	b, _ := io.ReadAll(r.Body)
	return b
}

func main() {
	client := &http.Client{Timeout: 120 * time.Second}
	guides := []obj{}
	for _, g := range guidesIn {
		body, _ := json.Marshal(g)
		t0 := time.Now()
		req, _ := http.NewRequest("POST", "https://cdpfleet.com/v1/tools/guide", bytes.NewReader(body))
		req.Header.Set("x-api-key", key)
		req.Header.Set("content-type", "application/json")
		res, err := client.Do(req)
		if err != nil {
			log.Fatal(err)
		}
		raw, _ := io.ReadAll(res.Body)
		res.Body.Close()
		var run obj
		if err := json.Unmarshal(raw, &run); err != nil || (res.StatusCode != 200 && res.StatusCode != 202) {
			log.Fatalf("guide %d %s", res.StatusCode, raw)
		}
		// A guide that takes longer than 55 s answers 202 "running": ask its run until it's done.
		for run["status"] == "running" {
			q, _ := http.NewRequest("GET", fmt.Sprint(run["status_url"])+"?wait=55", nil)
			q.Header.Set("x-api-key", key)
			r, err := client.Do(q)
			if err != nil {
				log.Fatal(err)
			}
			b, _ := io.ReadAll(r.Body)
			r.Body.Close()
			run = obj{}
			if err := json.Unmarshal(b, &run); err != nil {
				log.Fatalf("run %d %s", r.StatusCode, b)
			}
		}
		seconds := math.Round(time.Since(t0).Seconds()*10) / 10
		r, _ := run["result"].(obj)
		files, _ := r["files"].(obj)
		var failed any
		if f, ok := r["failed"].(obj); ok {
			failed = obj{"step": f["step"], "error": f["error"], "message": f["message"]}
		} else if e, ok := r["error"]; ok {
			failed = obj{"step": nil, "error": e, "message": r["message"]}
		}
		steps := []obj{}
		list, _ := r["steps"].([]any)
		for _, x := range list {
			s := x.(obj)
			var pictureBytes any
			if f, ok := files[fmt.Sprint(s["picture"])].(obj); ok {
				pictureBytes = f["bytes"]
			}
			steps = append(steps, obj{"n": s["n"], "action": s["action"], "text": s["text"], "framed": s["box"] != nil, "url": s["url"], "picture_bytes": pictureBytes})
		}
		ok, _ := r["ok"].(bool)
		out := obj{"name": g["name"], "url": g["url"], "status": run["status"], "seconds": seconds, "ok": ok, "failed": failed, "steps": steps, "html": nil, "slides": nil}
		// The guide as one HTML file: every picture inside it, nothing loaded from elsewhere.
		if f, ok := files["guide"].(obj); ok {
			html := fetch(f["url"].(string))
			out["html"] = obj{
				"bytes":           len(html),
				"pictures":        len(imgRe.FindAll(html, -1)),
				"inline_pictures": len(inlineRe.FindAll(html, -1)),
				"outside_loads":   len(outsideRe.FindAll(html, -1)),
			}
		}
		// The PowerPoint: a zip with one ppt/slides/slideN.xml per slide.
		if f, ok := files["guide-slides"].(obj); ok {
			pptx := fetch(f["url"].(string))
			names := map[string]bool{}
			for _, m := range slideRe.FindAll(pptx, -1) {
				names[string(m)] = true
			}
			out["slides"] = obj{"bytes": len(pptx), "zip": bytes.HasPrefix(pptx, []byte("PK")), "slides": len(names)}
		}
		guides = append(guides, out)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	enc.Encode(obj{"measured_at": time.Now().UTC().Format(time.RFC3339Nano), "language": "go", "guides": guides})
}
