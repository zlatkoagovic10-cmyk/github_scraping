const SLUG_TO_DB = {
  us: "US",
  usa: "US",
  "united-states": "US",
  united_states: "US",
  india: "India",
  uk: "UK",
  "united-kingdom": "UK",
  united_kingdom: "UK",
  germany: "Germany",
  canada: "Canada",
  japan: "Japan",
  france: "France",
  brazil: "Brazil",
  australia: "Australia",
  netherlands: "Netherlands",
  sweden: "Sweden",
  spain: "Spain",
  italy: "Italy",
  poland: "Poland",
  ukraine: "Ukraine",
  russia: "Russia",
  china: "China",
  indonesia: "Indonesia",
  nigeria: "Nigeria",
  israel: "Israel",
  mexico: "Mexico",
  argentina: "Argentina",
  philippines: "Philippines",
  vietnam: "Vietnam",
  turkey: "Turkey",
  "czech-republic": "Czech Republic",
  czech_republic: "Czech Republic",
  portugal: "Portugal",
  romania: "Romania",
  pakistan: "Pakistan",
  colombia: "Colombia",
  "south-korea": "South Korea",
  south_korea: "South Korea",
};

export function slugToDbCountry(slug) {
  const key = String(slug || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (!key) return "";
  if (SLUG_TO_DB[key]) return SLUG_TO_DB[key];
  return key
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function dbCountryToSlug(dbCountry) {
  const name = String(dbCountry || "").trim();
  if (!name) return "";
  const lower = name.toLowerCase();
  for (const [slug, db] of Object.entries(SLUG_TO_DB)) {
    if (db.toLowerCase() === lower) return slug.replace(/_/g, "-");
  }
  return lower.replace(/\s+/g, "-");
}

export function dbCountryToDisplayName(dbCountry) {
  return String(dbCountry || "").trim() || dbCountryToSlug(dbCountry);
}
