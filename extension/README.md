# GitHub Archive Outreach

Chrome extension to **browse scraped contacts** from your Supabase `github_users` table and **send email** via Gmail or Outlook web compose.

No Node.js server. No GitHub personal access token. No live scraping or gayanvoice markdown.

## Setup

1. In Supabase (same project as githubScraiping), run:
   - `schema/github_users.sql`
   - `schema/github_users_enrichment.sql`
   - `schema/country_stats.sql`
   - `schema/extension_anon_read.sql` (allows the extension anon key to read archive tables)
2. Scrape users in the management admin so `github_users` has `country` and `email`.
3. Load unpacked extension from this folder in Chrome.
4. Open the extension popup → confirm Supabase URL and anon key → **Test connection** → **Save**.
5. Open any `github.com` page → click the **👥** button → pick a country → **Send** on a contact.

## How it works

| Step | Source |
|------|--------|
| Country list | `github_user_country_stats` or `github_users` via Supabase REST |
| Contact rows | `github_users` where `email` is not null |
| Send | Opens Gmail/Outlook compose (or `mailto:`) with subject/body; tracks send count locally |

## Configuration

Defaults match `frontend/.env` in the githubScraiping repo. Override in the popup if you use another project.

## License

MIT
