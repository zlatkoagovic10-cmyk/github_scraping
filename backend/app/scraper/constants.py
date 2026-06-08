DEFAULT_COUNTRIES = [
    "US", "India", "UK", "Germany", "Canada", "Japan", "France", "Brazil",
    "Australia", "Netherlands", "Sweden", "Spain", "Italy",
    "Poland", "Ukraine", "Russia", "China", "Indonesia", "Nigeria", "Israel",
    "Mexico", "Argentina", "Philippines", "Vietnam", "Turkey", "Czech Republic",
    "Portugal", "Romania", "Pakistan",
]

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

# Fewer buckets = faster runs; still covers most users
DEFAULT_FOLLOWER_BUCKETS = ["0..99", "100..999", "1000..9999"]
DEFAULT_DATE_BUCKETS = [
    "2008-01-01..2014-12-31",
    "2015-01-01..2020-12-31",
    "2021-01-01..2025-12-31",
]

SEARCH_MAX_RESULTS = 1000
PER_PAGE = 100
UPSERT_BATCH_SIZE = 100
SKIP_SCRAPE_HOURS = 24
REQUEST_DELAY_MIN = 0.0
REQUEST_DELAY_MAX = 0.05
PROFILE_FETCH_WORKERS = 30
PROFILE_ENRICH_CHUNK = 50
GRAPHQL_BATCH_SIZE = 50
RECENT_SKIP_MAX_LOGINS = 8000
RATE_LIMIT_THROTTLE_BELOW = 80
GITHUB_API = "https://api.github.com"
