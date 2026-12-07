#!/usr/bin/env python3
"""Read one Greenhouse, Lever, or Ashby public job board as JSON Lines."""

import json
import re
import sys
import time
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

USER_AGENT = "job-board-api-reference (+https://github.com/job-data-labs)"
PAGE_DELAY = 1.1
PAGE_SIZE = 100
SUPPORTED = ("greenhouse", "lever", "ashby")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


OPENER = build_opener(ProxyHandler({}), NoRedirect())


def text(value):
    if not isinstance(value, str):
        return None
    return " ".join(value.split()) or None


def resolve_board(ats, reference):
    if ats not in SUPPORTED:
        raise ValueError("Choose an ATS from: " + ", ".join(SUPPORTED))
    token = reference.strip()
    region = "global"
    if re.match(r"^https?://", token, re.IGNORECASE):
        url = urlsplit(token)
        if url.username or url.password or url.port not in (None, 80, 443):
            raise ValueError("Use a public hosted board URL")
        first = unquote(url.path.lstrip("/").split("/", 1)[0])
        name = url.hostname or ""
        if ats == "greenhouse" and re.fullmatch(r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io", name):
            token = parse_qs(url.query).get("for", [first])[0]
        elif ats == "lever" and name in ("jobs.lever.co", "jobs.eu.lever.co"):
            token = first
            region = "eu" if name == "jobs.eu.lever.co" else "global"
        elif ats == "ashby" and name == "jobs.ashbyhq.com":
            token = first
        else:
            raise ValueError("Use a hosted URL for the selected ATS")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_. -]{0,149}", token):
        raise ValueError("Use a valid board token or hosted board URL")
    return token, region


def posting_date(value):
    try:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            timestamp = datetime.fromtimestamp(value / 1000, timezone.utc)
        elif isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            return date.fromisoformat(value).isoformat()
        elif isinstance(value, str) and re.match(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}", value):
            timestamp = datetime.fromisoformat(value[:-1] + "+00:00" if value.endswith("Z") else value)
            if timestamp.tzinfo is None:
                timestamp = timestamp.replace(tzinfo=timezone.utc)
        else:
            return None
        return timestamp.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    except (ValueError, OverflowError, OSError):
        return None


def public_url(value):
    if not isinstance(value, str) or not value.strip():
        return None
    value = value.strip()
    try:
        url = urlsplit(value)
    except ValueError:
        return None
    if url.scheme in ("https", "http") and url.hostname and not url.username and not url.password:
        return value
    return None


def listing(ats, payload):
    entries = payload
    if ats != "lever":
        entries = payload.get("jobs") if isinstance(payload, dict) else None
    if not isinstance(entries, list):
        raise ValueError(f"{ats} returned an unexpected listing shape")
    return entries


def map_posting(ats, token, job):
    if not isinstance(job, dict):
        return None
    company = None
    if ats == "greenhouse":
        company = job.get("company_name")
        title = job.get("title")
        location = (job.get("location") or {}).get("name")
        departments = [text(entry.get("name")) for entry in (job.get("departments") or [])]
        department = ", ".join(dict.fromkeys(value for value in departments if value))
        posted = job.get("first_published")
        link = job.get("absolute_url")
    elif ats == "lever":
        categories = job.get("categories") or {}
        title = job.get("text")
        locations = [text(entry) for entry in (categories.get("allLocations") or [])]
        location = categories.get("location") or " | ".join(dict.fromkeys(value for value in locations if value))
        department = categories.get("department")
        posted = job.get("createdAt")
        link = job.get("hostedUrl")
    else:
        if job.get("isListed") is False:
            return None
        title = job.get("title")
        location = job.get("location")
        department = job.get("department")
        posted = job.get("publishedAt")
        link = job.get("jobUrl")
    title = text(title)
    job_url = public_url(link)
    if not title or not job_url:
        return None
    return {"ats": ats, "board": token, "company": text(company), "title": title, "location": text(location),
            "department": text(department), "posted_at": posting_date(posted), "job_url": job_url}


def cooldown(header, attempt):
    try:
        if header is None:
            raise ValueError("Missing Retry-After")
        header = header.strip()
        if header.isdigit():
            seconds = int(header)
        else:
            until = parsedate_to_datetime(header)
            until = until if until.tzinfo is not None else until.replace(tzinfo=timezone.utc)
            seconds = (until - datetime.now(timezone.utc)).total_seconds()
        return max(PAGE_DELAY, seconds)
    except (ValueError, OverflowError):
        return PAGE_DELAY * 2 ** attempt


def fetch_json(url):
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for attempt in range(3):
        try:
            with OPENER.open(request, timeout=20) as response:
                if response.headers.get("cf-mitigated") == "challenge" or response.headers.get_content_type() == "text/html":
                    raise ValueError("Access stopped (challenge or unexpected HTML)")
                return json.load(response)
        except HTTPError as error:
            with error:
                status = error.code
                headers = error.headers
                if status == 403 or headers.get("cf-mitigated") == "challenge":
                    raise ValueError(f"Access stopped (HTTP {status}, forbidden or challenge)") from None
                if 300 <= status < 400:
                    raise ValueError("Board redirected. Use its current public hosted board URL.") from None
                if headers.get_content_type() == "text/html":
                    raise ValueError(f"Access stopped (HTTP {status}, unexpected HTML)") from None
                if status != 429 or attempt == 2:
                    raise ValueError(f"HTTP {status}") from None
                wait = cooldown(headers.get("Retry-After"), attempt)
                if wait > 30:
                    raise ValueError("HTTP 429. Retry after the server cooldown.") from None
            time.sleep(wait)


def fetch_board(ats, reference, request=fetch_json, pause=time.sleep):
    token, region = resolve_board(ats, reference)
    encoded = quote(token, safe="")
    if ats == "greenhouse":
        base = f"https://boards-api.greenhouse.io/v1/boards/{encoded}/jobs"
    elif ats == "ashby":
        base = f"https://api.ashbyhq.com/posting-api/job-board/{encoded}"
    else:
        domain = "api.eu.lever.co" if region == "eu" else "api.lever.co"
        base = f"https://{domain}/v0/postings/{encoded}"

    offset = 0
    seen = set()
    while True:
        url = f"{base}?mode=json&skip={offset}&limit={PAGE_SIZE}" if ats == "lever" else base
        entries = listing(ats, request(url))
        new_count = 0
        for job in entries:
            if ats == "lever" and isinstance(job, dict):
                key = job.get("id") or json.dumps(job, sort_keys=True)
                if key in seen:
                    continue
                seen.add(key)
            new_count += 1
            row = map_posting(ats, token, job)
            if row is not None:
                yield row
        if ats != "lever" or not entries:
            return
        if not new_count:
            raise ValueError("Listing repeated a page")
        if len(entries) < PAGE_SIZE:
            return
        offset += len(entries)
        pause(PAGE_DELAY)


def main():
    if len(sys.argv) != 3:
        print("Usage: python examples/fetch_board.py <ats> <board-token-or-url>", file=sys.stderr)
        return 2
    try:
        for row in fetch_board(sys.argv[1].lower(), sys.argv[2]):
            print(json.dumps(row, ensure_ascii=True))
    except (ValueError, URLError, OSError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
