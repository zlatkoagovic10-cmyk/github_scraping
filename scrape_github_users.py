#!/usr/bin/env python3
"""
Scrape public GitHub user profiles via the official REST API and upsert into Supabase.

Example:
  export GITHUB_TOKEN=ghp_...
  export SUPABASE_URL=https://xxx.supabase.co
  export SUPABASE_KEY=eyJ...
  python scrape_github_users.py --max-per-location 500

  python scrape_github_users.py --token ghp_xxx --target-countries US,India,UK --max-per-location 200
"""

from __future__ import annotations

import argparse
import logging
import os
import random
import sys
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import requests
from supabase import Client, create_client

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)

GITHUB_API = "https://api.github.com"
DEFAULT_COUNTRIES = [
    "US",
    "India",
    "UK",
    "Germany",
    "Canada",
    "Japan",
    "France",
    "Brazil",
    "Australia",
    "Netherlands",
    "Sweden",
    "Spain",
    "Italy",
    "Poland",
    "Ukraine",
    "Russia",
    "China",
    "Indonesia",
    "Nigeria",
    "Israel",
    "Mexico",
    "Argentina",
    "Philippines",
    "Vietnam",
    "Turkey",
    "Czech Republic",
    "Portugal",
    "Romania",
    "Pakistan",
]

# GitHub location: qualifier values (English names work best in search)
COUNTRY_LOCATION_TERMS: dict[str, str] = {
    "US": "United States",
    "India": "India",
    "UK": "United Kingdom",
    "Germany": "Germany",
    "Canada": "Canada",
    "Japan": "Japan",
    "France": "France",
    "Brazil": "Brazil",
    "Australia": "Australia",
    "Netherlands": "Netherlands",
    "Sweden": "Sweden",
    "Spain": "Spain",
    "Italy": "Italy",
    "Poland": "Poland",
    "Ukraine": "Ukraine",
    "Russia": "Russia",
    "China": "China",
    "Indonesia": "Indonesia",
    "Nigeria": "Nigeria",
    "Israel": "Israel",
    "Mexico": "Mexico",
    "Argentina": "Argentina",
    "Philippines": "Philippines",
    "Vietnam": "Vietnam",
    "Turkey": "Turkey",
    "Czech Republic": "Czech Republic",
    "Portugal": "Portugal",
    "Romania": "Romania",
    "Pakistan": "Pakistan",
}

FOLLOWER_BUCKETS = ["0..9", "10..99", "100..999", "1000..9999", "10000.."]

DATE_BUCKETS = [
    "2008-01-01..2010-12-31",
    "2011-01-01..2013-12-31",
    "2014-01-01..2016-12-31",
    "2017-01-01..2019-12-31",
    "2020-01-01..2022-12-31",
    "2023-01-01..2025-12-31",
]

SEARCH_MAX_RESULTS = 1000
PER_PAGE = 100
UPSERT_BATCH_SIZE = 100
SKIP_SCRAPE_HOURS = 24
REQUEST_DELAY_MIN = 0.5
REQUEST_DELAY_MAX = 1.0


class GitHubClient:
    def __init__(self, token: str) -> None:
        self.session = requests.Session()
        self.session.headers.update(
            {
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            }
        )

    def _throttle(self) -> None:
        time.sleep(random.uniform(REQUEST_DELAY_MIN, REQUEST_DELAY_MAX))

    def _handle_rate_limit(self, response: requests.Response) -> None:
        if response.status_code != 403:
            return
        remaining = response.headers.get("X-RateLimit-Remaining")
        if remaining is not None and remaining != "0":
            return
        reset_header = response.headers.get("X-RateLimit-Reset")
        if not reset_header:
            return
        reset_at = int(reset_header)
        sleep_for = max(0, reset_at - time.time()) + 2
        log.warning("Rate limited. Sleeping %.1f seconds until reset.", sleep_for)
        time.sleep(sleep_for)

    def request(self, method: str, url: str, **kwargs: Any) -> requests.Response:
        last_error: Exception | None = None
        for attempt in range(5):
            self._throttle()
            try:
                response = self.session.request(method, url, timeout=60, **kwargs)
            except requests.RequestException as exc:
                last_error = exc
                log.warning("Request failed (attempt %s): %s", attempt + 1, exc)
                time.sleep(2 ** attempt)
                continue

            if response.status_code == 403:
                remaining = response.headers.get("X-RateLimit-Remaining")
                if remaining == "0":
                    self._handle_rate_limit(response)
                    continue
                return response

            if response.status_code in (502, 503, 504):
                log.warning("GitHub %s, retrying...", response.status_code)
                time.sleep(2 ** attempt)
                continue

            return response

        if last_error:
            raise last_error
        raise RuntimeError(f"Failed after retries: {method} {url}")

    def search_users(self, query: str, page: int = 1) -> dict[str, Any]:
        url = f"{GITHUB_API}/search/users"
        response = self.request(
            "GET",
            url,
            params={"q": query, "per_page": PER_PAGE, "page": page},
        )
        if response.status_code == 422:
            log.warning("Unprocessable search query: %s", query)
            return {"total_count": 0, "items": []}
        response.raise_for_status()
        return response.json()

    def get_user(self, login: str) -> dict[str, Any] | None:
        url = f"{GITHUB_API}/users/{login}"
        response = self.request("GET", url)
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return response.json()


def build_search_query(location_term: str, followers: str, created: str) -> str:
    return f"location:{location_term} followers:{followers} created:{created}"


def parse_github_timestamp(value: str | None) -> str | None:
    if not value:
        return None
    return value


def user_to_row(user: dict[str, Any], country: str) -> dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    return {
        "id": user["id"],
        "login": user["login"],
        "name": user.get("name"),
        "location": user.get("location"),
        "company": user.get("company"),
        "email": user.get("email"),
        "bio": user.get("bio"),
        "public_repos": user.get("public_repos"),
        "followers": user.get("followers"),
        "following": user.get("following"),
        "created_at": parse_github_timestamp(user.get("created_at")),
        "updated_at": parse_github_timestamp(user.get("updated_at")),
        "last_scraped_at": now,
        "country": country,
    }


def load_recently_scraped_logins(supabase: Client) -> set[str]:
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=SKIP_SCRAPE_HOURS)).isoformat()
    logins: set[str] = set()
    page_size = 1000
    offset = 0

    while True:
        result = (
            supabase.table("github_users")
            .select("login")
            .gte("last_scraped_at", cutoff)
            .range(offset, offset + page_size - 1)
            .execute()
        )
        rows = result.data or []
        if not rows:
            break
        for row in rows:
            logins.add(row["login"])
        if len(rows) < page_size:
            break
        offset += page_size

    log.info("Loaded %d logins scraped within the last %d hours.", len(logins), SKIP_SCRAPE_HOURS)
    return logins


def upsert_batches(supabase: Client, rows: list[dict[str, Any]]) -> None:
    for i in range(0, len(rows), UPSERT_BATCH_SIZE):
        batch = rows[i : i + UPSERT_BATCH_SIZE]
        supabase.table("github_users").upsert(batch, on_conflict="login").execute()
        log.info("Upserted batch of %d rows.", len(batch))


def scrape(
    github: GitHubClient,
    supabase: Client,
    countries: list[str],
    max_per_location: int | None,
) -> None:
    seen_logins: set[str] = set()
    recently_scraped = load_recently_scraped_logins(supabase)
    pending_rows: list[dict[str, Any]] = []
    country_counts: dict[str, int] = {c: 0 for c in countries}

    for country in countries:
        location_term = COUNTRY_LOCATION_TERMS.get(country, country)
        log.info("=== Country: %s (location: %s) ===", country, location_term)

        if max_per_location is not None and country_counts[country] >= max_per_location:
            log.info("Already at max_per_location for %s, skipping.", country)
            continue

        for followers in FOLLOWER_BUCKETS:
            for created in DATE_BUCKETS:
                if max_per_location is not None and country_counts[country] >= max_per_location:
                    break

                query = build_search_query(location_term, followers, created)
                log.info("Search: %s", query)

                page = 1
                fetched_for_query = 0

                while fetched_for_query < SEARCH_MAX_RESULTS:
                    if max_per_location is not None and country_counts[country] >= max_per_location:
                        break

                    try:
                        data = github.search_users(query, page=page)
                    except requests.HTTPError as exc:
                        log.error("Search failed for %s: %s", query, exc)
                        break

                    items = data.get("items") or []
                    total = data.get("total_count", 0)
                    if not items:
                        break

                    log.info(
                        "Query page %d: %d items (total_count=%d)",
                        page,
                        len(items),
                        total,
                    )

                    for item in items:
                        login = item.get("login")
                        if not login:
                            continue

                        if login in seen_logins:
                            continue
                        seen_logins.add(login)

                        if login in recently_scraped:
                            log.debug("Skip %s (scraped within 24h)", login)
                            continue

                        if max_per_location is not None and country_counts[country] >= max_per_location:
                            break

                        try:
                            user = github.get_user(login)
                        except requests.HTTPError as exc:
                            log.error("Failed to fetch user %s: %s", login, exc)
                            continue

                        if not user:
                            continue

                        row = user_to_row(user, country)
                        if not row.get("email"):
                            continue
                        pending_rows.append(row)
                        country_counts[country] += 1
                        fetched_for_query += 1

                        if len(pending_rows) >= UPSERT_BATCH_SIZE:
                            upsert_batches(supabase, pending_rows)
                            pending_rows.clear()

                    if len(items) < PER_PAGE:
                        break
                    if page * PER_PAGE >= min(total, SEARCH_MAX_RESULTS):
                        break
                    page += 1

        if pending_rows:
            upsert_batches(supabase, pending_rows)
            pending_rows.clear()

        log.info("Finished %s: %d users stored this run.", country, country_counts[country])

    log.info("Scrape complete. Total unique logins processed: %d", len(seen_logins))


def parse_countries(value: str) -> list[str]:
    return [c.strip() for c in value.split(",") if c.strip()]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Scrape GitHub public users into Supabase (deduplicated)."
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN"),
        help="GitHub personal access token (or GITHUB_TOKEN / GH_TOKEN env)",
    )
    parser.add_argument(
        "--supabase-url",
        default=os.environ.get("SUPABASE_URL"),
        help="Supabase project URL (or SUPABASE_URL env)",
    )
    parser.add_argument(
        "--supabase-key",
        default=os.environ.get("SUPABASE_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY"),
        help="Supabase service role key (or SUPABASE_KEY env)",
    )
    parser.add_argument(
        "--target-countries",
        default=",".join(DEFAULT_COUNTRIES),
        help="Comma-separated country keys (default: all developer-rich countries)",
    )
    parser.add_argument(
        "--max-per-location",
        type=int,
        default=None,
        help="Max new users to fetch per country (optional cap)",
    )
    args = parser.parse_args()

    if not args.token:
        log.error("Missing GitHub token. Pass --token or set GITHUB_TOKEN.")
        return 1
    if not args.supabase_url or not args.supabase_key:
        log.error("Missing Supabase credentials. Set SUPABASE_URL and SUPABASE_KEY.")
        return 1

    countries = parse_countries(args.target_countries)
    unknown = [c for c in countries if c not in COUNTRY_LOCATION_TERMS]
    if unknown:
        log.warning(
            "No predefined location term for: %s. Using country name as location.",
            ", ".join(unknown),
        )
        for c in unknown:
            COUNTRY_LOCATION_TERMS[c] = c

    github = GitHubClient(args.token)
    supabase = create_client(args.supabase_url, args.supabase_key)

    try:
        scrape(github, supabase, countries, args.max_per_location)
    except KeyboardInterrupt:
        log.info("Interrupted by user.")
        return 130
    except Exception:
        log.exception("Scraper failed.")
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
