---
name: cdpfleet-browser
description: Use cdpfleet's remote browsers to open, read, test or screenshot web pages. Use when a task needs a real browser, a page as seen from another country, or a check of a live page (links, errors, SEO, cookies).
---

# Working with cdpfleet browsers

Pick the lightest tool that does the job:

1. **Read or capture one page:** `scrape`, `screenshot_url` or `pdf_url`. No browser to manage.
2. **Check a page:** `broken_links`, `page_health`, `seo_check`, `security_headers`, `page_weight`, `cookie_check`. Several countries: `geo_compare`, `access_check`, `price_check`.
3. **Click through a site:** `launch_browser`, `navigate`, `snapshot`, then `click` / `type` using the role and name from the snapshot. Take a new `snapshot` after the page changes.

Rules:

- Always call `close_browser` when finished: an open browser uses the plan's threads.
- If a result says a run is still going, call the status tool it names (`check_status`, `page_tool_status`, `job_status`, `agent_result`) with the ID it gave.
- For a sign-in or any step only the user can do, call `live_view`, give them the link and wait. Don't ask for their password.
- Confirm with the user before submitting a form, buying, posting or deleting anything.
- If a site refuses access, say so. Don't try to get around it.
- `launch_browser` uses cdpfleet's residential proxy by default, billed per GB. Tell the user before heavy browsing.
