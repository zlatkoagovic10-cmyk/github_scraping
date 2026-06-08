"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Token } from "@/lib/types";

export default function TokensPage() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [token, setToken] = useState("");
  const [label, setLabel] = useState("default");
  const [error, setError] = useState("");

  function load() {
    apiFetch<Token[]>("/tokens").then(setTokens).catch((e) => setError(e.message));
  }

  useEffect(() => {
    load();
  }, []);

  async function addToken(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/tokens", {
        method: "POST",
        body: JSON.stringify({ token, label, is_active: true }),
      });
      setToken("");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function toggle(id: string, is_active: boolean) {
    await apiFetch(`/tokens/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_active }),
    });
    load();
  }

  async function refresh(id: string) {
    await apiFetch(`/tokens/${id}/refresh-rate-limit`, { method: "POST" });
    load();
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">GitHub Tokens</h1>

      <form onSubmit={addToken} className="card mb-8 max-w-lg">
        <h2 className="mb-4 font-medium">Add token</h2>
        <input
          className="input mb-3"
          placeholder="ghp_…"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          required
          type="password"
        />
        <input
          className="input mb-4"
          placeholder="Label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button type="submit" className="btn-primary">
          Save encrypted token
        </button>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </form>

      <div className="space-y-4">
        {tokens.map((t) => (
          <div key={t.id} className="card flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-medium">
                {t.label}{" "}
                {t.is_active && (
                  <span className="ml-2 rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">
                    active
                  </span>
                )}
              </p>
              <p className="text-sm text-github-light">
                Preview: {t.token_preview || "—"} · Rate limit: {t.rate_limit_remaining ?? "?"}
                {t.rate_limit_reset_at && (
                  <> · resets {new Date(t.rate_limit_reset_at).toLocaleString()}</>
                )}
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => refresh(t.id)} className="btn-secondary">
                Refresh limits
              </button>
              <button
                onClick={() => toggle(t.id, !t.is_active)}
                className="btn-secondary"
              >
                {t.is_active ? "Deactivate" : "Activate"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
