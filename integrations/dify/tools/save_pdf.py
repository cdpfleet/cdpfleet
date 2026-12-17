from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.client import page_body, request


class SavePdfTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        pdf = request(
            self.runtime.credentials.get("api_key"),
            "POST",
            "/functions/pdf",
            {**page_body(tool_parameters), "format": tool_parameters.get("page_size") or "A4"},
            file=True,
        )
        yield self.create_blob_message(pdf, meta={"mime_type": "application/pdf", "filename": "page.pdf"})
