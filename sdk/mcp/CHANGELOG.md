# Changelog

## 0.3.0 — 2026-12-07

- New tools for every remaining Function: `pdf_url`, `geo_compare`, `raw_page`.
- `start_job` adds `watch` (a page's XHR/fetch calls, WebSocket messages and element changes) and `warmup`
  (browse a site like a person into a persistent profile); both need a `duration`. New `stop_job`.
- Monitors: `create_monitor`, `list_monitors`, `get_monitor_changes`, `delete_monitor` (paid plans).

## 0.2.0 — 2026-11-18

- Functions as tools: `scrape`, `screenshot_url`, `map_site`, `start_job` (batch, crawl), `job_status`.
- Named browsers: every browser tool takes `browser_name`, up to 5 browsers per key.
