# cdpfleet-mcp — MCP server for real remote browsers

Let Claude, Cursor, Codex or any MCP client drive a real browser on [cdpfleet](https://cdpfleet.com):
pick Chrome, Edge, Brave, Firefox, Camoufox and more; browse through a residential IP by country
or your own proxy; read pages as accessibility snapshots; hand the browser to a person through
live view (captchas, one-time codes); every session is recorded.

**Claude Code**

```bash
claude mcp add cdpfleet -e CDPFLEET_API_KEY=your-key -- npx -y cdpfleet-mcp
```

**Claude Desktop, Cursor and others**

```json
{ "mcpServers": { "cdpfleet": { "command": "npx", "args": ["-y", "cdpfleet-mcp"], "env": { "CDPFLEET_API_KEY": "your key" } } } }
```

Optional `CDPFLEET_PROXY`: the default proxy (else the cdpfleet residential proxy, billed per GB).

Tools: `launch_browser`, `navigate`, `snapshot`, `click`, `type`, `press`, `wait_for`,
`screenshot`, `evaluate`, `live_view`, `close_browser`, `downloads`, `list_browsers`, `account`.
Launch with `downloads: true` (paid plans) and `downloads` lists the files the session downloaded, with private links, after `close_browser`.

Every browser tool takes an optional `browser_name` (default `default`), so several agents can each drive their own
browser on one key (up to 5; each counts against your plan's threads).

No browser to drive (Functions): `scrape` (a page as Markdown, text, links or HTML, optionally from a country),
`screenshot_url`, `pdf_url` (a page as a PDF), `geo_compare` (the same page from 2–5 countries, with a diff),
`raw_page` (rendered HTML, redirects, and the page's XHR/fetch calls, cookies and console), `map_site` (a site's URLs).

On paid plans: `start_job` (`batch`, `crawl`, `watch` — record a page's XHR/fetch, WebSocket and element changes —
or `warmup` — browse a site like a person into a profile), `job_status` and `stop_job`; and monitors that check a page
on a schedule and keep each change as a diff: `create_monitor`, `list_monitors`, `get_monitor_changes`, `delete_monitor`.
And AI browser agents: `run_agent` hands a task in plain words to browser-use, CUAWright, the OpenAI Agents SDK with
Playwright MCP, browser-control (Claude Code) or agent-browser, which does it in a fresh browser of yours with your
own LLM key (saved once in the dashboard: API keys → AI model keys); `agent_result` picks up a longer run's answer.

Private tabs (paid plans): `open_private_tab` opens one of your saved private tabs — a browser with its own persistent
profile that keeps cookies, logins and storage between uses — and the browser tools drive it; `close_private_tab` ends
it and keeps the profile. `list_private_tabs`, `save_private_tab`, `share_private_tab`, `list_private_tab_shares`,
`revoke_private_tab_share` and `delete_private_tab` (needs `confirm: true`) manage them (hosted server now; this
package from its next release).

Docs: https://cdpfleet.com/docs/mcp
