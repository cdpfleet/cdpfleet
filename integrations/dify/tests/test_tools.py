"""Live tests against production: CDPFLEET_API_KEY=... python tests/test_tools.py (from integrations/dify)."""

import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from dify_plugin.entities.tool import ToolInvokeMessage  # noqa: E402
from dify_plugin.errors.tool import ToolProviderCredentialValidationError  # noqa: E402

from provider.cdpfleet import CdpfleetProvider  # noqa: E402
from tools.check_page import CheckPageTool  # noqa: E402
from tools.client import CdpfleetError  # noqa: E402
from tools.compare_countries import CompareCountriesTool  # noqa: E402
from tools.list_site_urls import ListSiteUrlsTool  # noqa: E402
from tools.read_page import ReadPageTool  # noqa: E402
from tools.save_pdf import SavePdfTool  # noqa: E402
from tools.take_screenshot import TakeScreenshotTool  # noqa: E402

KEY = os.environ.get("CDPFLEET_API_KEY", "")
URL = "https://example.com"


def run(tool_class, **params):
    messages = list(tool_class.from_credentials({"api_key": KEY}).invoke(params))
    by_type = {}
    for message in messages:
        by_type.setdefault(message.type, []).append(message.message)
    return by_type


@unittest.skipUnless(KEY, "set CDPFLEET_API_KEY")
class LiveTools(unittest.TestCase):
    def test_provider_accepts_key_and_refuses_a_bad_one(self):
        CdpfleetProvider()._validate_credentials({"api_key": KEY})
        with self.assertRaises(ToolProviderCredentialValidationError) as raised:
            CdpfleetProvider()._validate_credentials({"api_key": "not-a-key"})
        self.assertIn("not valid", str(raised.exception))

    def test_read_page(self):
        out = run(ReadPageTool, url=URL, format="markdown")
        self.assertIn("Example Domain", out[ToolInvokeMessage.MessageType.TEXT][0].text)
        data = out[ToolInvokeMessage.MessageType.JSON][0].json_object
        self.assertEqual(data["http_status"], 200)
        self.assertTrue(data["links"])

    def test_read_page_text_from_a_country(self):
        out = run(ReadPageTool, url=URL, format="text", country="DE")
        self.assertIn("documentation examples", out[ToolInvokeMessage.MessageType.TEXT][0].text)

    def test_take_screenshot(self):
        blob = run(TakeScreenshotTool, url=URL, full_page=True)[ToolInvokeMessage.MessageType.BLOB][0].blob
        self.assertTrue(blob.startswith(b"\x89PNG"))

    def test_save_pdf(self):
        blob = run(SavePdfTool, url=URL, page_size="Letter")[ToolInvokeMessage.MessageType.BLOB][0].blob
        self.assertTrue(blob.startswith(b"%PDF"))

    def test_compare_countries(self):
        rows = run(CompareCountriesTool, url=URL, countries="us, de")[ToolInvokeMessage.MessageType.JSON][0]
        rows = rows.json_object["countries"]
        self.assertEqual([row["country"] for row in rows], ["us", "de"])
        self.assertIn("Example Domain", rows[0]["content"])

    def test_compare_countries_needs_two(self):
        with self.assertRaises(CdpfleetError):
            run(CompareCountriesTool, url=URL, countries="us")

    def test_list_site_urls(self):
        out = run(ListSiteUrlsTool, url="https://cdpfleet.com", max_urls=5)
        urls = out[ToolInvokeMessage.MessageType.JSON][0].json_object["urls"]
        self.assertTrue(0 < len(urls) <= 5)

    def test_check_page(self):
        result = run(CheckPageTool, url=URL, check="security-headers")[ToolInvokeMessage.MessageType.JSON][0]
        self.assertEqual(result.json_object.get("status"), "done")

    def test_api_error_is_readable(self):
        with self.assertRaises(CdpfleetError) as raised:
            run(ReadPageTool, url="not a url", format="markdown")
        self.assertNotIn(KEY, str(raised.exception))


if __name__ == "__main__":
    unittest.main(verbosity=2)
