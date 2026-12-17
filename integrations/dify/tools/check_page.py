from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.client import CdpfleetError, page_body, request

CHECKS = {"page-health", "broken-links", "seo", "security-headers"}
# Each request waits up to 50 s, so a check gets about four minutes in all.
MAX_POLLS = 4


class CheckPageTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        check = tool_parameters.get("check") or "page-health"
        if check not in CHECKS:
            raise CdpfleetError(f"Unknown check {check!r}. Use one of: {', '.join(sorted(CHECKS))}.")
        api_key = self.runtime.credentials.get("api_key")
        run = request(api_key, "POST", f"/tools/{check}", {"url": page_body(tool_parameters)["url"], "wait": 50})
        for _ in range(MAX_POLLS):
            if run.get("status") != "running":
                break
            run = request(api_key, "GET", f"/tools/runs/{run['run_id']}", params={"wait": 50})
        if run.get("status") == "running":
            raise CdpfleetError(
                f"The check is still running. Read it later in your cdpfleet dashboard, run {run.get('run_id')}."
            )
        yield self.create_json_message(run)
