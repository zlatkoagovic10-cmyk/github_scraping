import { createClient } from "./supabase";
import { getApiBaseUrl } from "./api-url";

export function getSupabaseConfigError(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || url.includes("your-project")) {
    return "NEXT_PUBLIC_SUPABASE_URL is missing or still a placeholder in frontend/.env";
  }
  if (!key || key.length < 20) {
    return "NEXT_PUBLIC_SUPABASE_ANON_KEY is missing in frontend/.env";
  }
  return null;
}

/** Turn Supabase / API errors into plain English for the UI. */
export function formatAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("email rate limit")) {
    return (
      "Supabase blocked too many sign-up emails from this network. " +
      "Wait about 1 hour, then try Register again (the app now uses server registration to avoid this). " +
      "Or create the user in Supabase Dashboard → Authentication → Users."
    );
  }
  if (m.includes("rate limit")) {
    return "Too many attempts. Please wait a few minutes and try again.";
  }
  if (m.includes("invalid login") || m.includes("invalid credentials")) {
    return "Wrong email or password.";
  }
  if (m.includes("already registered") || m.includes("already been registered")) {
    return "This email is already registered. Use Sign in instead.";
  }
  if (m.includes("fetch") || m.includes("failed to fetch")) {
    return (
      "Cannot reach the API. Start the backend (backend\\start-api.ps1), then restart " +
      "the frontend (npm run dev). The app uses /backend proxy — you do not need NEXT_PUBLIC_API_URL."
    );
  }
  return message;
}

export async function registerViaServer(
  email: string,
  password: string,
  registrationSecret?: string
): Promise<{ ok: boolean; message: string; email: string }> {
  const res = await fetch(`${getApiBaseUrl()}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      registration_secret: registrationSecret || null,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail || res.statusText;
    throw new Error(formatAuthError(typeof detail === "string" ? detail : JSON.stringify(detail)));
  }
  return data;
}

export async function grantAdminAccess(
  accessToken: string,
  registrationSecret?: string
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${getApiBaseUrl()}/auth/grant-admin`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(registrationSecret
        ? { "X-Registration-Secret": registrationSecret }
        : {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail || res.statusText;
    throw new Error(formatAuthError(typeof detail === "string" ? detail : String(detail)));
  }
  return data;
}

export async function refreshSession() {
  const supabase = createClient();
  await supabase.auth.refreshSession();
}
