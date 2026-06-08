# GitHub User Scraper → Supabase

Scrapes public GitHub profiles via the [official REST API](https://docs.github.com/en/rest), deduplicates in memory and in PostgreSQL, and upserts into Supabase.

**Management UI:** See [README-MANAGEMENT.md](./README-MANAGEMENT.md) for the FastAPI + Next.js admin site.

## Setup

1. Create a GitHub [personal access token](https://github.com/settings/tokens) with `read:user` (public data only needs no extra scopes for public profiles).

2. In Supabase → **SQL Editor**, run `schema/github_users.sql`.

3. Install dependencies:

```bash
pip install -r requirements.txt
```

4. Set environment variables:

```bash
set GITHUB_TOKEN=ghp_your_token
set SUPABASE_URL=https://your-project.supabase.co
set SUPABASE_KEY=your_service_role_key
```

Use the **service role** key so the scraper can upsert without RLS blocking writes (or add policies that allow insert/update on `github_users`).

## Usage

```bash
# All default countries, no cap
python scrape_github_users.py

# Subset of countries, max 200 new users per country
python scrape_github_users.py --target-countries US,India,UK --max-per-location 200

# Pass token on CLI
python scrape_github_users.py --token ghp_xxx --max-per-location 50
```

## How it works

- Each country is searched with **5 follower buckets × 6 join-date buckets** (30 queries per country) to stay under GitHub’s 1,000 results per search.
- `/search/users` finds logins; `/users/{login}` loads full profile fields.
- **Deduplication:** global `seen_logins` set + `upsert(..., on_conflict="login")`.
- **Re-scrape guard:** logins with `last_scraped_at` within 24 hours are skipped.
- **Profile data:** bio (description), email (profile + public emails API + bio text), company, blog, Twitter, GitHub URL.
- **Rate limits:** sleeps until `X-RateLimit-Reset` + 2s on 403 when remaining is 0; 0.5–1s delay between all requests.

## Files

| File | Purpose |
|------|---------|
| `scrape_github_users.py` | Main scraper |
| `schema/github_users.sql` | Table DDL |
| `requirements.txt` | Python dependencies |
