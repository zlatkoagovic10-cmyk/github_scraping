-- Per-country and composite indexes for fast filtering by country (LAN clients)
-- Run after github_users.sql and github_users_enrichment.sql
-- Safe to re-run (IF NOT EXISTS). New rows are indexed automatically on INSERT/UPSERT.

-- Global: filter by country + sort (most list queries)
CREATE INDEX IF NOT EXISTS idx_github_users_country_email_scraped
    ON github_users (country, last_scraped_at DESC)
    WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_github_users_country_email_followers
    ON github_users (country, followers DESC)
    WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_github_users_country_email_created
    ON github_users (country, created_at DESC)
    WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_github_users_country_email_login
    ON github_users (country, login)
    WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_github_users_country_email_repos
    ON github_users (country, public_repos DESC)
    WHERE email IS NOT NULL;

-- Partial index per scrape country (optimizes WHERE country = 'X' from other PCs)
CREATE INDEX IF NOT EXISTS idx_gu_country_us ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'US' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_india ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'India' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_uk ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'UK' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_germany ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Germany' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_canada ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Canada' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_japan ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Japan' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_france ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'France' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_brazil ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Brazil' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_australia ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Australia' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_netherlands ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Netherlands' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_sweden ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Sweden' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_spain ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Spain' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_italy ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Italy' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_poland ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Poland' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_ukraine ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Ukraine' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_russia ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Russia' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_china ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'China' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_indonesia ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Indonesia' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_nigeria ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Nigeria' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_israel ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Israel' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_mexico ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Mexico' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_argentina ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Argentina' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_philippines ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Philippines' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_vietnam ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Vietnam' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_turkey ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Turkey' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_czech_republic ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Czech Republic' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_portugal ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Portugal' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_romania ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Romania' AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gu_country_pakistan ON github_users (last_scraped_at DESC, followers DESC, login) WHERE country = 'Pakistan' AND email IS NOT NULL;

-- Catch-all for any other country value stored in the future
CREATE INDEX IF NOT EXISTS idx_github_users_country_other
    ON github_users (country, last_scraped_at DESC)
    WHERE email IS NOT NULL AND country IS NOT NULL;

ANALYZE github_users;
