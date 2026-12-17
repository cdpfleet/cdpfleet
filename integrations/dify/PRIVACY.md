# Privacy

This plugin is a client for the cdpfleet API. It does not collect, store or log any user data itself, and it
keeps nothing between calls.

## What is sent, and where

Each tool call sends one HTTPS request to `https://cdpfleet.com/v1` with:

- your cdpfleet API key (in the `x-api-key` header), which Dify stores as an encrypted credential;
- the input of the tool: the page URL, the optional country code and the tool's options (format, page size,
  full page, countries, number of URLs, the check to run).

cdpfleet then opens that URL in a browser it runs and returns the page content, a screenshot, a PDF or the check
result to Dify. Nothing is sent to any other third party by the plugin.

## What cdpfleet keeps

cdpfleet (the service, not this plugin) processes these requests under its privacy policy,
https://cdpfleet.com/privacy. In short: usage records for metering and billing, server logs for up to 35 days,
and, if run history is turned on in your account, what you asked and what came back for 7 days. Your API key is
stored only as a one-way hash and is never kept with the run history. You can turn run history off in the
cdpfleet dashboard.

## Contact

publish@cdpfleet.com
