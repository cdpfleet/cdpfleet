# cdpfleet

cdpfleet opens web pages in real browsers, so a Dify workflow or agent sees a page the way a visitor does,
including pages that need JavaScript.

Source: https://github.com/cdpfleet/cdpfleet/tree/main/integrations/dify

## Tools

| Tool | What it returns |
|---|---|
| Read Page | The page as Markdown, plain text or HTML, with its links |
| Take Screenshot | A PNG image of the visible part or the whole page |
| Save Page as PDF | The page as a PDF file (A4 or Letter) |
| Compare Countries | The page as seen from 2 to 5 countries, with a diff against the first |
| List Site URLs | A site's URLs from its sitemaps and the links on its start page |
| Check Page | Page errors and failed requests, broken links, SEO tags or security headers |

Every tool takes the page URL. Read Page, Take Screenshot and Save Page as PDF also take an optional two-letter
country code (for example `de`) to load the page from that country.

## Setup

1. Create an account at https://cdpfleet.com/app.
2. In the dashboard, open **API keys** and copy a key.
3. In Dify, install the cdpfleet plugin from the Marketplace, open **Tools → cdpfleet → Authorize**, paste the
   API key and save. Dify checks the key with one request.

## Usage

- **Workflow**: add a cdpfleet tool node, for example Read Page with the URL from a start variable, and pass its
  `text` output to an LLM node to summarize the page.
- **Agent**: add the cdpfleet tools to an agent app. The agent fills in the URL (and the country or the check)
  from the conversation, for example "read https://example.com and list its headings".
- Take Screenshot and Save Page as PDF return files that the next nodes can use or that the chat shows.

Use sites you own or are allowed to access.

## Connection requirements

The plugin sends HTTPS requests to `https://cdpfleet.com/v1` and to no other host, so the Dify plugin runtime
needs outbound access to `cdpfleet.com` on port 443. A page call takes up to about a minute; Check Page can take
up to four minutes and then answers with a run ID to read in the dashboard.

## Troubleshooting

- **The API key is not valid**: copy the key again from the dashboard; keys that were deleted stop working.
- **Too many requests**: every call uses one of your plan's browser threads while it runs. Run fewer at once.
- **Compare Countries asks for codes**: enter 2 to 5 codes separated by commas, for example `us,de,fr`.

## Privacy

See [PRIVACY.md](PRIVACY.md) and https://cdpfleet.com/privacy.

## Links

- API documentation: https://cdpfleet.com/docs/functions
- Support: publish@cdpfleet.com
