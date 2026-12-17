from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.client import page_body, request


class TakeScreenshotTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        image = request(
            self.runtime.credentials.get("api_key"),
            "POST",
            "/functions/screenshot",
            {**page_body(tool_parameters), "full_page": tool_parameters.get("full_page") is True, "format": "png"},
            file=True,
        )
        yield self.create_blob_message(image, meta={"mime_type": "image/png", "filename": "screenshot.png"})
