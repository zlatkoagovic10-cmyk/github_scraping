import { isLoopbackApiUrl } from "./api-discovery.js";
import { rememberApiMode } from "./api-bases.js";
import { DEFAULT_API_URL } from "./constants.js";

const CACHE_KEY = "ghceWorkingApiBase";
const CACHE_TS_KEY = "ghceWorkingApiBaseAt";
const CACHE_TTL_MS = 5 * 60 * 1000;

let memoryBase = null;
let memoryAt = 0;

async function getSyncLanUrl() {
  try {
    const { apiUrl } = await chrome.storage.sync.get("apiUrl");
    const u = String(apiUrl || "").replace(/\/$/, "");
    if (u && !isLoopbackApiUrl(u)) return u;
  } catch {
    /* ignore */
  }
  return DEFAULT_API_URL.replace(/\/$/, "");
}

/**
 * Cached working URL. Never use localhost cache when sync points at a LAN server.
 */
export async function getPreferredApiBase() {
  const syncLan = await getSyncLanUrl();

  if (memoryBase && Date.now() - memoryAt < CACHE_TTL_MS) {
    if (isLoopbackApiUrl(memoryBase) && syncLan && memoryBase !== syncLan) {
      memoryBase = null;
    } else {
      return memoryBase;
    }
  }

  try {
    const data = await chrome.storage.local.get([CACHE_KEY, CACHE_TS_KEY]);
    const base = data[CACHE_KEY];
    const at = data[CACHE_TS_KEY] || 0;
    if (base && Date.now() - at < CACHE_TTL_MS) {
      if (isLoopbackApiUrl(base) && syncLan && base !== syncLan) {
        return null;
      }
      memoryBase = base;
      memoryAt = at;
      return base;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function setPreferredApiBase(base) {
  const n = String(base || "").replace(/\/$/, "");
  if (!n) return;
  memoryBase = n;
  memoryAt = Date.now();
  try {
    await chrome.storage.local.set({
      [CACHE_KEY]: n,
      [CACHE_TS_KEY]: memoryAt,
    });
    await rememberApiMode(n);
  } catch {
    /* ignore */
  }
}

export function clearPreferredApiBase() {
  memoryBase = null;
  memoryAt = 0;
  chrome.storage.local.remove([CACHE_KEY, CACHE_TS_KEY]).catch(() => {});
}
