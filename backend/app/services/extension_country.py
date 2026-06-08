"""Country slug ↔ DB country name (matches extension country-slug.js)."""

from __future__ import annotations

SLUG_TO_DB: dict[str, str] = {
    "us": "US",
    "usa": "US",
    "united-states": "US",
    "united_states": "US",
    "india": "India",
    "uk": "UK",
    "united-kingdom": "UK",
    "united_kingdom": "UK",
    "germany": "Germany",
    "canada": "Canada",
    "japan": "Japan",
    "france": "France",
    "brazil": "Brazil",
    "australia": "Australia",
    "netherlands": "Netherlands",
    "sweden": "Sweden",
    "spain": "Spain",
    "italy": "Italy",
    "poland": "Poland",
    "ukraine": "Ukraine",
    "russia": "Russia",
    "china": "China",
    "indonesia": "Indonesia",
    "nigeria": "Nigeria",
    "israel": "Israel",
    "mexico": "Mexico",
    "argentina": "Argentina",
    "philippines": "Philippines",
    "vietnam": "Vietnam",
    "turkey": "Turkey",
    "czech-republic": "Czech Republic",
    "czech_republic": "Czech Republic",
    "portugal": "Portugal",
    "romania": "Romania",
    "pakistan": "Pakistan",
    "colombia": "Colombia",
    "south-korea": "South Korea",
    "south_korea": "South Korea",
}


def slug_to_db_country(slug: str) -> str:
    key = str(slug or "").strip().lower().replace(" ", "_")
    if not key:
        return ""
    if key in SLUG_TO_DB:
        return SLUG_TO_DB[key]
    return " ".join(part.capitalize() for part in key.replace("_", "-").split("-") if part)


def db_country_to_slug(db_country: str) -> str:
    name = str(db_country or "").strip()
    if not name:
        return ""
    lower = name.lower()
    for slug, db in SLUG_TO_DB.items():
        if db.lower() == lower:
            return slug.replace("_", "-")
    return lower.replace(" ", "-")


def db_country_to_display(db_country: str) -> str:
    return str(db_country or "").strip() or db_country_to_slug(db_country)
