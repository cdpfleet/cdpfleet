from typing import Any

import requests

BASE_URL = "https://cdpfleet.com/v1"
# A page may take up to max_wait (at most 60 s) plus a few seconds to come back.
TIMEOUT = (10, 90)


class CdpfleetError(Exception):
    pass


def request(api_key: str | None, method: str, path: str, body: dict | None = None,
            params: dict | None = None, file: bool = False) -> Any:
    """Call the cdpfleet API. Returns parsed JSON, or the raw bytes when `file` is set."""
    key = (api_key or "").strip()
    if not key:
        raise CdpfleetError("Add your cdpfleet API key first.")
    try:
        response = requests.request(
            method,
            f"{BASE_URL}{path}",
            headers={"x-api-key": key},
            json=body,
            params=params,
            timeout=TIMEOUT,
        )
    except requests.RequestException:
        # The exception text can carry the request; keep the key out of messages.
        raise CdpfleetError("Could not reach cdpfleet. Try again.") from None
    if not response.ok:
        raise CdpfleetError(_message(response))
    if file:
        return response.content
    return response.json() if response.content else None


def _message(response: requests.Response) -> str:
    if response.status_code == 401:
        return "The API key is not valid. Copy it again from your cdpfleet dashboard."
    try:
        data = response.json()
    except ValueError:
        data = {}
    message = data.get("message") or data.get("error") if isinstance(data, dict) else None
    return message or f"cdpfleet answered with status {response.status_code}"


def page_body(params: dict[str, Any]) -> dict[str, Any]:
    """The fields every page function takes: url and an optional country."""
    url = str(params.get("url") or "").strip()
    if not url:
        raise CdpfleetError("Enter the URL of a page.")
    body: dict[str, Any] = {"url": url}
    country = str(params.get("country") or "").strip().lower()
    if country:
        body["country"] = country
    return body
