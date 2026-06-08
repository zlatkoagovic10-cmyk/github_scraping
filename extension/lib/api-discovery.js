import {
  DEFAULT_SERVER_HOST,
  DEFAULT_SERVER_PORT,
  DEFAULT_API_URL,
  FALLBACK_SERVER_HOSTS,
} from "./constants.js";

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost"];

function parseHostFromUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function buildProbeHosts(storedApiUrl = "") {
  const fromStored = parseHostFromUrl(storedApiUrl);
  return [
    ...new Set(
      [
        DEFAULT_SERVER_HOST,
        ...FALLBACK_SERVER_HOSTS,
        fromStored,
        ...LOOPBACK_HOSTS,
      ].filter(Boolean)
    ),
  ];
}

export function isLoopbackApiUrl(url) {
  const host = parseHostFromUrl(url);
  return host === "127.0.0.1" || host === "localhost";
}

async function probeHost(host, port, timeoutMs) {
  const paths = ["/extension/ping", "/health/ping", "/health"];
  for (const path of paths) {
    try {
      const hit = await probePath(host, port, path, timeoutMs);
      if (hit) return hit;
    } catch {
      /* try next */
    }
  }
  return null;
}

async function probePath(host, port, path, timeoutMs) {
  const res = await fetch(`http://${host}:${port}${path}`, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.apiUrl) return String(data.apiUrl).replace(/\/$/, "");
  if (data.host) return `http://${data.host}:${data.port || port}`;
  return `http://${host}:${port}`;
}

/** @deprecated use probeHost */
async function _legacyProbe(host, port, timeoutMs) {
  return probePath(host, port, "/health/ping", timeoutMs);
}

/** Parallel /health probes — fast discovery on startup. */
export async function discoverApiUrl(port = DEFAULT_SERVER_PORT, options = {}) {
  const hosts = options.hosts || buildProbeHosts(options.storedApiUrl);
  const timeoutMs = options.timeoutMs ?? 8000;

  const results = await Promise.allSettled(
    hosts.map((host) => probeHost(host, port, timeoutMs))
  );

  for (const r of results) {
    if (r.status === "fulfilled" && r.value) return r.value;
  }
  return null;
}

export function originPattern(apiUrl) {
  try {
    const u = new URL(apiUrl);
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

export { DEFAULT_API_URL };
