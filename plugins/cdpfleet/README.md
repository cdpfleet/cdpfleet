# cdpfleet plugin

Lets your AI assistant open public web pages in a real Chrome browser in the cloud to read and check them: read a page as Markdown, take a screenshot or a PDF, compare how it looks from different countries or screen sizes, and check it for broken links, JavaScript errors, SEO, structured data, security headers, page weight, cookies and third parties. It only looks: it can't click, type, sign in to a site, or save, share or delete anything.

The plugin connects to cdpfleet's Page Testing MCP server at `https://cdpfleet.com/mcp/pages`. Nothing runs on your computer, and there is no key to paste: your app opens a cdpfleet sign-in page the first time. Each call starts a new headless Chrome without cookies or logins, loads the page through cdpfleet's free Community proxy, and ends it afterwards. It isn't connected to the browser on your computer.

## What you need

A cdpfleet account ([sign up](https://cdpfleet.com/app#sign-up)); the free plan works. Each page opened uses a little browser time from your plan.

## Try it

- "Check our pricing page for broken links and JavaScript errors."
- "Show me how our home page looks on a phone, a tablet and a desktop screen."
- "Compare our home page as seen from the US and Germany."

## What it can access

Only public web pages you ask it to open, and your cdpfleet account's usage. Nothing is recorded, and pages, screenshots and PDFs aren't stored by cdpfleet. Use it on sites you are allowed to access. Disconnect it any time in the dashboard: API keys → Connected AI apps.

[Documentation](https://cdpfleet.com/docs/mcp/pages) · [Support](https://cdpfleet.com/support) · [Privacy Policy](https://cdpfleet.com/privacy) · [Terms](https://cdpfleet.com/terms)
