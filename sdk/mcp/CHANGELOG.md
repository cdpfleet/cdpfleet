# Changelog

## 0.6.0 — 2026-12-23

- `reach_page`: open a page that turns a plain browser away. It tries real browser setups one after another, each on a fresh
  residential IP, waits out the bot checks a visitor gets, and hands back the cookies and the setup that got through so
  your own code can carry on there. It stops early when the site says the page doesn't exist.
- `browser: "best"` (Best coverage, dedicated plans with 2+ threads) on every page tool that takes a browser, and on
  `create_monitor`: the page is reached first through those setups, then the tool runs there. `list_monitors` names the
  setup that got in.
- `make_guide`: a step-by-step guide on a public page from steps you give (click, type, press, wait): a picture a step
  with the place framed, as one HTML file and a PowerPoint (`POST /v1/tools/guide`).
- `run_form_rows`: a recorded and tested form run once per row, from a list of objects or CSV text
  (`POST /v1/recipes/{id}/rows`); `list_recipes` has the ids.
- `website_to_ebook`, `website_to_slides`, `website_to_warc`, `contact_sheet`: an article or a few pages as an EPUB 3 and
  FB2 e-book, pages as a PowerPoint, a page load as a WARC 1.1 archive (logins taken out), and a site's pages as thumbnails
  on one sheet.
- `create_feed`, `list_feeds`, `feed_changes`, `feed_link`: a list on a page watched as a feed (new, removed and changed
  rows), read with a `since` cursor so only what is new since the last call comes back, and a public RSS / JSON Feed link.
  `create_feed` also makes a live dataset (`kind: "dataset"`, read with `get_dataset`), a website time machine
  (`kind: "archive"`, read with `page_versions`) and an image feed with a gallery (`kind: "images"`), and takes an
  `ai_rule` (with `model`, the user's saved key) and a daily or weekly `digest`.

- `extract_css`, `extract_embeds`, `extract_code`, `extract_equations`, `extract_footnotes`, `extract_navigation`,
  `interactive_elements`, `media_sources`: one page read for its computed CSS, iframes, code examples, formulas, footnotes,
  menus, controls, and video, audio and subtitle sources (listed only).
- `find_hidden_api` takes `wait_for` (a CSS selector or milliseconds), as the API does: data a page asks for after the
  load event, such as a search box's results, was missed without it.
- `scrape` and `find_hidden_api` read a `wait_for` of digits sent as a string (`"4000"`) as milliseconds, not as a CSS
  selector: some clients send every argument as a string.
- `extract_lists`: the items a page repeats (products, search results, posts) as a table, scrolling down for more when
  asked, or the list that holds an item you point at with a CSS selector.
- `accessibility_check`, `visual_compare`, `social_preview`, `ready_for_ai`: what an automatic accessibility check finds,
  what changed between two addresses, how a link looks when shared, and what AI crawlers can read of a page.
- `need_browser`, `test_selector`, `api_schema`, `agent_view`: the simplest way to get a value, a selector tested on many
  pages, a page's JSON calls as OpenAPI, and what each view of a page leaves out.
- `consent_check`, `compare_storage`: cookies and trackers before a choice, after Accept and after Reject, and what a page
  keeps in the browser compared between two visits, addresses or countries. Names and sizes, never values.
- `download_zip`, `page_evidence`: a page's pictures or linked files in one ZIP, and a dated record of a page with fingerprints.
- `page_video`, `site_video`: a page, or several pages of a site, scrolled smoothly in one MP4 or WebM.
- `site_check`, `page_templates`: up to 100 pages of a site in one report, and a site's pages sorted into templates with a crawl plan.
- `test_proxies`: a list of proxies against one page.
- `capture_har`, `compare_har`, `request_to_code`, `inspect_websockets`, `detect_technologies`: a page load as HAR, two loads
  or HAR files compared, a request as curl/fetch/Python/Playwright code, a page's WebSockets, and what a site is built with.
  Credentials are taken out by default.
- `ask_page`, `extract_to_format`: a question about a page answered with the passage it rests on, and a page read into your own
  fields, each value checked against the page. With the AI model key saved in the account.
- `list_recipes`, `run_recipe`: the tasks and forms recorded in the dashboard, run with your values.
- `inspect_form`: the forms of a page with their fields, rules and choices.
- `create_monitor` takes `tool` and `options`: a Toolbox check daily or weekly, with an alert when something new is wrong.

## 0.5.2 — 2026-12-14

- `extract_media` no longer fails on a page with an inline SVG whose source isn't available.
- `page_health` returns its findings and Web Vitals (they were missing), and no longer counts the proxy's own 407s.
- `block_test` says whether the page looks the same without each kind of request, and what it saves.
- Finished checks, page tool runs and agent runs print their ID; `price_check` says what to do when it finds no price.

## 0.5.1 — 2026-12-13

- Every tool has a title and safety hints (MCP tool annotations): whether it only reads, can change or delete
  something, and reaches the open web, so an AI app can ask before the ones that matter.
- Private tabs have one driver at a time and any number of watchers (`open_private_tab` with `watch: true`), and
  `share_private_tab` with `mode: "cdp"` makes a link for an AI agent or a script.
- `mcpName`, the package's name in the official MCP Registry: `io.github.cdpfleet/browser`.

## 0.5.0 — 2026-12-12

- Checks across countries: `price_check` (a product's price from up to 5 countries, 50 on paid plans, cheapest
  first), `access_check` (whether a page loads, is geo-blocked, challenged or rate limited per country),
  `check_url` (where a link really leads: redirect chain, final domain, certificate, hosts it loads, password forms,
  downloads, plain-language warnings) and `check_status` for a check that was still running.
- Page tools: `structured_data`, `extract_tables`, `extract_media`, `find_hidden_api` read a page as data;
  `compare_screens` (screen sizes, browsers, headless vs headful) and `browser_access` compare it; `seo_check`,
  `cookie_check`, `tracker_check`, `page_health`, `security_headers`, `page_weight`, `broken_links` and `fonts_used`
  audit it; `block_test` finds what can be blocked; `page_snapshot` saves it as MHTML; `linked_files` lists the documents
  it links to; `page_tool_status` reads a run that was still going.
- Private tabs (paid plans): a saved browser with its own profile that keeps cookies, logins, storage and the pages
  you had open between uses, for any ongoing task. `list_private_tabs`, `save_private_tab`, `open_private_tab` (the
  browser tools then drive it), `close_private_tab`, `share_private_tab` (a link capped in minutes, view or use),
  `list_private_tab_shares`, `revoke_private_tab_share`, `delete_private_tab` (needs `confirm: true`).
- Run history: `list_runs` and `get_run` read your tool runs of the last 7 days.
- `launch_browser` with a `profile` now keeps what pages store (localStorage, IndexedDB) in that profile.

## 0.4.0 — 2026-12-12

- AI browser agents (paid plans): `run_agent` runs browser-use, CUAWright, the OpenAI Agents SDK with Playwright MCP,
  browser-control (Claude Code) or agent-browser on a task in a fresh browser, with your own LLM key saved on
  cdpfleet, and waits up to `wait_s` for the answer, steps, tokens and cost; `agent_result` picks up a longer run.

## 0.3.0 — 2026-12-07

- New tools for every remaining Function: `pdf_url`, `geo_compare`, `raw_page`.
- `start_job` adds `watch` (a page's XHR/fetch calls, WebSocket messages and element changes) and `warmup`
  (browse a site like a person into a persistent profile); both need a `duration`. New `stop_job`.
- Monitors: `create_monitor`, `list_monitors`, `get_monitor_changes`, `delete_monitor` (paid plans).

## 0.2.0 — 2026-11-18

- Functions as tools: `scrape`, `screenshot_url`, `map_site`, `start_job` (batch, crawl), `job_status`.
- Named browsers: every browser tool takes `browser_name`, up to 5 browsers per key.
