/**
 * API base URL for browser requests.
 * Uses Next.js rewrite `/backend/*` → FastAPI (see next.config.mjs).
 */
export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/backend`;
  }
  return (
    process.env.API_PROXY_TARGET ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  );
}

/**
 * Direct FastAPI URL for large multipart uploads.
 * Bypasses Next.js proxy (10MB default buffer) — uses port 8000 on the same host.
 */
export function getApiUploadBaseUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_API_DIRECT_URL?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;

  if (typeof window !== "undefined") {
    const { hostname, protocol } = window.location;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://127.0.0.1:8000";
    }
    return `${protocol}//${hostname}:8000`;
  }

  return process.env.API_PROXY_TARGET || "http://127.0.0.1:8000";
}
