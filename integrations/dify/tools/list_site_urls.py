from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.client import page_body, request


class ListSiteUrlsTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        max_urls = int(tool_parameters.get("max_urls") or 100)
        response = request(
            self.runtime.credentials.get("api_key"),
            "POST",
            "/functions/map",
            {"url": page_body(tool_parameters)["url"], "max_urls": max(1, min(max_urls, 5000))},
        )
        urls = response.get("urls") or []
        yield self.create_text_message("\n".join(urls))
        yield self.create_json_message({"urls": urls, "sources": response.get("sources")})
