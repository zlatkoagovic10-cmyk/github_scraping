import { createClient } from "./supabase";

/** Refresh if the access token expires within this many seconds. */
const REFRESH_MARGIN_SEC = 120;

function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError && err.message === "Failed to fetch") return true;
  if (err instanceof Error && /failed to fetch|network|fetch/i.test(err.message)) {
    return true;
  }
  return false;
}

/**
 * Read the current session from local storage (no network).
 * Supabase autoRefreshToken keeps it updated in the background.
 */
export async function getAccessToken(): Promise<string | null> {
  const supabase = createClient();

  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      console.warn("getSession error:", error.message);
      return null;
    }

    const session = data.session;
    if (!session?.access_token) return null;

    const now = Math.floor(Date.now() / 1000);
    const expiresAt = session.expires_at ?? 0;

    if (expiresAt - now > REFRESH_MARGIN_SEC) {
      return session.access_token;
    }

    return await refreshAccessTokenSafe(supabase, session.access_token, expiresAt);
  } catch (err) {
    if (isNetworkError(err)) {
      try {
        const { data } = await supabase.auth.getSession();
        return data.session?.access_token ?? null;
      } catch {
        return null;
      }
    }
    throw err;
  }
}

async function refreshAccessTokenSafe(
  supabase: ReturnType<typeof createClient>,
  fallbackToken: string,
  expiresAt: number
): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (!error && data.session?.access_token) {
      return data.session.access_token;
    }
  } catch (err) {
    if (!isNetworkError(err)) {
      console.warn("refreshSession error:", err);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  if (expiresAt > now) {
    return fallbackToken;
  }
  return null;
}

/** Call only after API returns 401. */
export async function refreshAccessToken(): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session?.access_token) return null;
  return refreshAccessTokenSafe(
    supabase,
    session.access_token,
    session.expires_at ?? 0
  );
}
