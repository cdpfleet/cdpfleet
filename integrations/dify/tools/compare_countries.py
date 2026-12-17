from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.client import CdpfleetError, page_body, request


class CompareCountriesTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        raw = str(tool_parameters.get("countries") or "")
        countries = [c.strip().lower() for c in raw.replace(" ", ",").split(",") if c.strip()]
        if not 2 <= len(countries) <= 5:
            raise CdpfleetError("Enter 2 to 5 country codes, for example us,de.")
        body = {"url": page_body(tool_parameters)["url"], "countries": countries, "formats": ["markdown"]}
        response = request(self.runtime.credentials.get("api_key"), "POST", "/functions/geo", body)
        results = response.get("results") or {}
        diff = (response.get("diff") or {}).get("markdown") or {}
        yield self.create_json_message({
            "countries": [
                {
                    "country": country,
                    "url": (results.get(country) or {}).get("url"),
                    "http_status": (results.get(country) or {}).get("status"),
                    "content": (results.get(country) or {}).get("markdown"),
                    "difference": diff.get(country),
                    "error": (results.get(country) or {}).get("error"),
                }
                for country in countries
            ]
        })
