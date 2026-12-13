# Changelog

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
