import { createClient } from "./supabase";
import { getApiBaseUrl } from "./api-url";
import { getAccessToken, refreshAccessToken } from "./auth-session";

export class ApiAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiAuthError";
  }
}

async function redirectToLogin(message?: string) {
  try {
    const supabase = createClient();
    await supabase.auth.signOut();
  } catch {
    /* ignore sign-out network errors */
  }
  if (typeof window !== "undefined") {
    const q = message ? `?error=${encodeURIComponent(message)}` : "";
    window.location.href = `/login${q}`;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retried = false
): Promise<T> {
  const token = await getAccessToken();
  if (!token) {
    await redirectToLogin("Session expired. Please sign in again.");
    throw new ApiAuthError("Not authenticated");
  }

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error(
      "Cannot reach the API. Start the backend on port 8000 (backend/start-api.ps1) and ensure API_PROXY_TARGET=http://127.0.0.1:8000 in frontend/.env."
    );
  }

  if (res.status === 401 && !retried) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiFetch<T>(path, options, true);
    }
    await redirectToLogin("Session expired. Please sign in again.");
    throw new ApiAuthError("Session expired");
  }

  if (res.status === 403) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    const detail = err.detail || "Admin access required";
    throw new Error(detail);
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    const detail =
      typeof err.detail === "string"
        ? err.detail
        : Array.isArray(err.detail)
          ? err.detail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join("; ")
          : res.statusText;
    if (res.status >= 500) {
      throw new Error(
        detail.includes("column") || detail.includes("42703")
          ? `${detail} — Run schema/github_users_enrichment.sql in the Supabase SQL Editor.`
          : `Server error (${res.status}): ${detail}`
      );
    }
    throw new Error(detail || res.statusText);
  }

  if (res.headers.get("content-type")?.includes("application/json")) {
    return res.json();
  }
  return res as unknown as T;
}

export type ScrapeRun = {
  id: string;
  status: string;
  started_at?: string;
  ended_at?: string;
  total_users_found: number;
  current_country?: string;
  countries_completed: string[];
  config: Record<string, unknown>;
  log_lines: { ts: string; message: string }[];
  rate_limit_remaining?: number;
  rate_limit_reset_at?: string;
  estimated_seconds_remaining?: number;
  last_error?: string;
};

export type ScrapeConfig = {
  countries: string[];
  max_per_location?: number | null;
  follower_buckets: string[];
  date_buckets: string[];
};
