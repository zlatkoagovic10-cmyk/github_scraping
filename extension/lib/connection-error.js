import { DEFAULT_API_URL } from "./constants.js";

const LAN_URL = DEFAULT_API_URL.replace(/\/$/, "");

/** User-facing connection errors for FastAPI management server. */
export function formatConnectionError(err, apiUrl = LAN_URL) {
  const raw = err?.message || String(err || "Connection failed");
  const target = String(apiUrl || LAN_URL).replace(/\/$/, "");

  const steps = [
    `1) On the SERVER PC: open PowerShell in backend, run .\\start-api.ps1 (API on port 8000).`,
    `2) On the SERVER PC (Admin): run .\\scripts\\open-firewall.ps1 as Administrator if LAN clients cannot connect.`,
    `3) In Chrome on THIS PC: open ${target}/extension/ping — you must see {"ok":true,...}.`,
    `4) Extension popup → Server URL = ${target} (not localhost if you are on another PC). Click Save, then Refresh status.`,
    `5) In Supabase SQL editor: run schema/extension_join_requests.sql once.`,
    `6) If Chrome asks to access the network, click Allow. Both PCs must be on the same Wi‑Fi/LAN.`,
  ].join("\n");

  if (/timed out|timeout|AbortError/i.test(raw)) {
    return `Cannot reach the management API at ${target}.\n\n${steps}`;
  }
  if (/failed to fetch|networkerror|ERR_CONNECTION/i.test(raw)) {
    return `Network blocked or API offline at ${target}.\n\n${steps}`;
  }
  if (/could not establish|refused/i.test(raw)) {
    return `Connection refused — is the FastAPI server running on the server PC?\n\n${steps}`;
  }
  return (
    raw.replace(/signal timed out\.?/gi, "").trim() ||
    `Cannot reach ${target}.\n\n${steps}`
  );
}
