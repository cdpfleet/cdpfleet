# Turn clicks into a how-to guide

**Easy** · 2026-12-24 · Google Chrome · [read it on cdpfleet.com](https://cdpfleet.com/docs/cases/turn-clicks-into-a-how-to-guide)

> One API call that does the steps of a how-to on a public site in a real browser and answers with a picture a step, the place to click framed, as one HTML file and a PowerPoint: a Wikipedia "Download as PDF" guide, a python.org step that matched two links, the selector that fixed it, and the same guide from an AI assistant over MCP (`make_guide`). Measured 2026-12-24, in Node.js, Python, Java, C# and Go.

## The problem

A how-to with screenshots is slow to make by hand and goes stale every time the site changes: take a screenshot, draw a box round the button, paste it, write the sentence, again for every step, and again next month. `POST /v1/tools/guide` takes the steps as data — click, type, press a key, wait, each on a CSS selector or on the element's visible text — and a browser on the fleet does them on the live site, takes a picture before each click with the place framed, and answers with the guide as one HTML file and as a PowerPoint, a slide a step. Run it again and the pictures are today's. An AI assistant can do the same with the MCP tool `make_guide`. It only goes to public addresses, sends only public search, lookup and calculator forms, and never types into a password, card or code field.

## What we used, and why

| What | Why |
|---|---|
| `POST https://cdpfleet.com/v1/tools/guide` `{"url", "name", "steps"}` | The whole guide in one call. Answers when it's done (up to `wait`, 55 s by default) with `result.steps`, `result.failed` and `result.files`. |
| `steps[].action` `click` / `type` / `press` / `wait` | What the step does. A `wait` with a number waits that many milliseconds; with a selector or text it waits for that element. |
| `steps[].selector` or `steps[].text` | Which element: a CSS selector, or its visible text, label or placeholder, exactly. When the text fits more than one visible element the step fails with `step_ambiguous` rather than guess. |
| `steps[].say` | The step's sentence in the guide; without it the guide writes one ("Click “Download as PDF”"). |
| `result.failed` `{step, error, message}` | The step that didn't work. The guide and the PowerPoint still come back, with the steps before it. |
| `result.files` | A picture a step (`step-1`, …), `guide` (one HTML file) and `guide-slides` (the PowerPoint), each a link kept for an hour. |
| MCP `make_guide` | The same tool for an AI assistant on the hosted MCP server: it answers with the steps as text and the file links. |

## How it works

1. Guide 1: on a Wikipedia article, open the Tools menu (a selector, with its own sentence), click "Download as PDF" (by its text), wait 1.5 s.
2. Guide 2: on python.org, open Downloads, then click "Windows" by its text.
3. Guide 3: the same, with a selector for the Windows link under "Looking for Python with a different OS?", then wait 1 s.
4. For each: the time from asking to the answer, what each step said, whether its place was framed, then download the guide's HTML file (its size, its pictures, anything it loads from elsewhere) and the PowerPoint (a zip; its slides).
5. Once: guide 3 again from an AI assistant's side, over the hosted MCP server with `make_guide`.

## The code

The same program in five languages, each verified on the production fleet (last run 2026-12-24):

- [Node.js](node.mjs) — npm install playwright@1.60.0 && node node.mjs
- [Python](main.py) — pip install playwright==1.60.0 requests aiohttp && python main.py
- [Java](Main.java) — Maven with com.microsoft.playwright:playwright:1.60.0 and com.google.code.gson:gson:2.11.0 (see templates/java), main class Main
- [C#](Program.cs) — dotnet new console, dotnet add package Microsoft.Playwright --version 1.60.0, replace Program.cs, dotnet run
- [Go](main.go) — go mod init example && go get github.com/playwright-community/playwright-go@v0.6000.0 && go run . (driver setup: templates/go/README.md)

Environment: `CDPFLEET_API_KEY` (see [cases/README.md](../README.md#environment)).

## What we got

| Run | Guide | What came back | Seconds | Files | Measured |
|---|---|---|---|---|---|
| node | 1. Save a Wikipedia article as a PDF | 3 steps — 1. Open the Tools menu [framed]; 2. Click “Download as PDF” [framed]; 3. Wait a moment | 17.6 | HTML 426 kB, 3 pictures inside; PowerPoint 341 kB, 4 slides | 2026-12-24T02:41:53.309Z |
| node | 2. Get Python for Windows | stopped at step 2: step_ambiguous — 1. Open Downloads [framed] — "Step 2: Several visible elements fit "Windows"; give a selector that fits one." | 45.2 | HTML 134 kB, 1 pictures inside; PowerPoint 116 kB, 2 slides | 2026-12-24T02:41:53.309Z |
| node | 3. Get Python for Windows | 3 steps — 1. Open Downloads [framed]; 2. Under "Looking for Python with a different OS?", click Windows [framed]; 3. Wait a moment | 22 | HTML 436 kB, 3 pictures inside; PowerPoint 349 kB, 4 slides | 2026-12-24T02:41:53.309Z |
| once · MCP make_guide | 3. Get Python for Windows | HTTP 200 · https://www.python.org/downloads/windows/ · A guide of 3 steps: "Get Python for Windows", starting at https://www.python.org/. · 1. Open Downloads · 2. Under "Looking for Python with a different OS?", click Windows · 3. Wait a moment | 19.3 | 5 links | 2026-12-24T02:32:24.945Z |

IP addresses are replaced with placeholders (203.0.113.x); equal addresses stay equal. Full output: [output.json](output.json).

## Takeaways

- **One call, a finished guide.** The Wikipedia guide came back with 3 steps in 17.6–38.6 s across the 5 runs: "Open the Tools menu", "Click “Download as PDF”", "Wait a moment". The two clicks have their place framed; the wait has a picture and no frame. The HTML file is 426–427 kB with all 3 pictures inside it and nothing loaded from elsewhere, so it opens offline and can be mailed or put on an intranet as it is. The PowerPoint has 4 slides: a title slide and one a step.
- **Text that fits two elements stops the guide, it doesn't guess.** On python.org "Windows" is both in the Downloads menu and on the page, so step 2 of guide 2 failed in every run (step_ambiguous): "Step 2: Several visible elements fit "Windows"; give a selector that fits one.". The answer still had a guide: the HTML file and a 2-slide PowerPoint with step 1.
- **A selector fixes it.** Guide 3 names the link with `p a[href="/downloads/windows/"]` and came back whole in 18.1–25.3 s, in every run, ending on https://www.python.org/downloads/windows/. Making this case found a bug: the mouse stayed where the Downloads link had been, so python.org's menu, which opens on hover, stayed open over the new page and covered the link. Step 2 failed with `step_failed`. Since 2026-12-24 the guide moves the mouse away once a click opens a new page, as a person would.
- **The same from an AI assistant.** Over MCP, `make_guide` with guide 3's steps answered in 19.3 s with the steps as text and 5 file links (a picture a step, the HTML file, the PowerPoint): "A guide of 3 steps: "Get Python for Windows", starting at https://www.python.org/." The assistant can pass the links on; they are kept for an hour.
- **Write the steps against what's on the page.** A text step has to match the element exactly as it reads on the page, and only one visible element may fit. A selector is safer on a page with menus. Pictures are 1280×800, taken before each click, so the frame shows where to click, not what happened after.
