import importlib.util
import io
import json
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("fetch_board_example", ROOT / "examples" / "fetch_board.py")
EXAMPLE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(EXAMPLE)
FIXTURES = json.loads((ROOT / "test" / "fixtures" / "boards.json").read_text(encoding="utf-8"))


class FetchBoardTests(unittest.TestCase):
    def test_public_feed_shapes(self):
        cases = (
            ("greenhouse", "stripe", "Stripe", "Dublin", "Engineering, Data", "https://job-boards.greenhouse.io/stripe/jobs/10"),
            ("lever", "spotify", None, "Stockholm", "Engineering", "https://jobs.lever.co/spotify/p1"),
            ("ashby", "openai", None, "London", "Engineering", "https://jobs.ashbyhq.com/openai/p1"),
        )
        for ats, token, company, location, department, url in cases:
            with self.subTest(ats=ats):
                self.assertEqual(list(EXAMPLE.fetch_board(ats, token, request=lambda _: FIXTURES[ats])), [{
                    "ats": ats, "board": token, "company": company, "title": "Data Engineer", "location": location,
                    "department": department, "posted_at": "2026-12-01T12:00:00.000Z", "job_url": url,
                }])

    def test_eu_lever_pages_sequentially(self):
        job = FIXTURES["lever"][0]
        pages = iter([[dict(job, id=str(i)) for i in range(100)], [dict(job, id="last")]])
        urls = []
        pauses = []

        def request(url):
            urls.append(urlsplit(url))
            return next(pages)

        rows = list(EXAMPLE.fetch_board("lever", "https://jobs.eu.lever.co/spotify", request=request, pause=pauses.append))
        self.assertEqual(len(rows), 101)
        self.assertTrue(all(url.hostname == "api.eu.lever.co" for url in urls))
        self.assertEqual([parse_qs(url.query)["skip"][0] for url in urls], ["0", "100"])
        self.assertEqual(pauses, [1.1])

    def test_rate_limit_and_challenge(self):
        url = "https://api.ashbyhq.com/posting-api/job-board/openai"
        headers = Message()
        headers["Content-Type"] = "application/json"
        headers["Retry-After"] = "3"
        rate_limit = HTTPError(url, 429, "Too Many Requests", headers, io.BytesIO())
        success = io.BytesIO(json.dumps(FIXTURES["ashby"]).encode())
        success.headers = headers
        with patch.object(EXAMPLE.OPENER, "open", side_effect=[rate_limit, success]) as requests, \
                patch.object(EXAMPLE.time, "sleep") as pauses:
            self.assertEqual(EXAMPLE.fetch_json(url), FIXTURES["ashby"])
            self.assertEqual(requests.call_count, 2)
            pauses.assert_called_once_with(3)

        blocked = HTTPError(url, 403, "Forbidden", headers, io.BytesIO())
        with patch.object(EXAMPLE.OPENER, "open", side_effect=blocked) as requests:
            with self.assertRaisesRegex(ValueError, "403"):
                EXAMPLE.fetch_json(url)
            requests.assert_called_once()


if __name__ == "__main__":
    unittest.main()
