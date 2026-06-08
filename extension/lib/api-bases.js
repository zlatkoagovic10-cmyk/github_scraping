import { isLoopbackApiUrl } from "./api-discovery.js";
import {
  DEFAULT_API_URL,
  DEFAULT_SERVER_HOST,
  DEFAULT_SERVER_PORT,
} from "./constants.js";

export const LOCAL_API_BASES = [
  `http://127.0.0.1:${DEFAULT_SERVER_PORT}`,
  `http://localhost:${DEFAULT_SERVER_PORT}`,
];

const MODE_KEY = "ghceApiMode";

/** LAN URLs other PCs use to reach the server PC. */
export function buildLanApiUrls(storedUrl = null) {
  const urls = [];
  const add = (url) => {
    const n = String(url || "").replace(/\/$/, "");
    if (n && !isLoopbackApiUrl(n) && !urls.includes(n)) urls.push(n);
  };
  const stored = String(storedUrl || "").replace(/\/$/, "");
  add(stored);
  add(DEFAULT_API_URL);
  add(`http://${DEFAULT_SERVER_HOST}:${DEFAULT_SERVER_PORT}`);
  return urls;
}

/**
 * Order bases for API calls.
 * - Network clients: LAN IP first (required to reach server on another PC).
 * - Server PC: localhost first after we learn it works locally.
 */
export async function buildApiBaseUrls(storedUrl = null) {
  const { [MODE_KEY]: mode } = await chrome.storage.local.get(MODE_KEY);
  const lan = buildLanApiUrls(storedUrl);
  const local = [...LOCAL_API_BASES];
  const stored = String(storedUrl || "").replace(/\/$/, "");
  const storedIsLan = stored && !isLoopbackApiUrl(stored);

  if (mode === "localhost") {
    return [...local, ...lan.filter((u) => !local.includes(u))];
  }
  if (storedIsLan) {
    return lan;
  }
  return [...lan, ...local.filter((u) => !lan.includes(u))];
}

export async function rememberApiMode(base) {
  const n = String(base || "").replace(/\/$/, "");
  if (!n) return;
  const mode = isLoopbackApiUrl(n) ? "localhost" : "lan";
  try {
    await chrome.storage.local.set({ [MODE_KEY]: mode });
  } catch {
    /* ignore */
  }
}
