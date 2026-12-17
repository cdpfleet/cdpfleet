from typing import Any

from dify_plugin import ToolProvider
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

from tools.client import CdpfleetError, request


class CdpfleetProvider(ToolProvider):
    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        try:
            request(credentials.get("api_key"), "GET", "/me")
        except CdpfleetError as e:
            raise ToolProviderCredentialValidationError(str(e)) from None
