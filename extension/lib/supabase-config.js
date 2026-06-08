/** Same project as githubScraiping frontend — override in extension popup if needed. */
export const DEFAULT_SUPABASE_URL =
  "https://mnjbeiyzgsfhzbrzvmbd.supabase.co";
export const DEFAULT_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1uamJlaXl6Z3NmaHpicnp2bWJkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0MTkxMjQsImV4cCI6MjA5NDk5NTEyNH0.o4W_vZF9XkZ8IPO57ai8vPii7dday78Q97nakl2MQ-Q";

export async function getSupabaseConfig() {
  const stored = await chrome.storage.sync.get([
    "supabaseUrl",
    "supabaseAnonKey",
  ]);
  return {
    url: String(stored.supabaseUrl || DEFAULT_SUPABASE_URL).replace(/\/$/, ""),
    key: String(stored.supabaseAnonKey || DEFAULT_SUPABASE_ANON_KEY).trim(),
  };
}
