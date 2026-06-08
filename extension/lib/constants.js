export const GITHUB_API = "https://api.github.com";
/** Management API (FastAPI) — extension join + archive browse */
export const DEFAULT_SERVER_HOST = "172.20.1.57";
export const FALLBACK_SERVER_HOSTS = ["172.20.1.57", "172.20.1.64"];
export const DEFAULT_SERVER_PORT = 8000;
export const DEFAULT_API_URL = `http://${DEFAULT_SERVER_HOST}:${DEFAULT_SERVER_PORT}`;
export const CACHE_TTL_MS = 1000 * 60 * 60 * 6;

export const NOREPLY_PATTERNS = [
  /noreply\.github\.com$/i,
  /users\.noreply\.github\.com$/i,
  /@users\.noreply\.github\.com$/i,
];

export const EMAIL_REGEX =
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
