# Changelog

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
