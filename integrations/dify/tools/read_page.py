from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.client import page_body, request


class ReadPageTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        fmt = tool_parameters.get("format") or "markdown"
        page = request(
            self.runtime.credentials.get("api_key"),
            "POST",
            "/functions/scrape",
            {**page_body(tool_parameters), "formats": [fmt, "links"]},
        )
        content = page.get(fmt) or ""
        yield self.create_text_message(content)
        yield self.create_json_message({
            "url": page.get("url"),
            "http_status": page.get("status"),
            "content": content,
            "links": page.get("links") or [],
            "partly_loaded": page.get("partial") is True,
        })
