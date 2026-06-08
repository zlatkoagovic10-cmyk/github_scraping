"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { apiFetch, ScrapeRun } from "@/lib/api";

export default function LiveProgressPage() {
  const { id } = useParams<{ id: string }>();
  const [run, setRun] = useState<ScrapeRun | null>(null);
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const [viewCountry, setViewCountry] = useState("");

  useEffect(() => {
    if (!id) return;
    apiFetch<ScrapeRun>(`/scrape/status/${id}`)
      .then(setRun)
      .catch((e) => setError(e.message));

    const supabase = createClient();
    const channel = supabase
      .channel(`run-${id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "scraping_runs",
          filter: `id=eq.${id}`,
        },
        (payload) => setRun(payload.new as ScrapeRun)
      )
      .subscribe();

    const poll = setInterval(() => {
      apiFetch<ScrapeRun>(`/scrape/status/${id}`).then(setRun).catch(() => {});
    }, 3000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(poll);
    };
  }, [id]);

  async function stopRun() {
    if (stopping) return;
    setStopping(true);
    setError("");
    try {
      await apiFetch<ScrapeRun>(`/scrape/stop/${id}`, { method: "POST" });
      for (let i = 0; i < 24; i++) {
        const updated = await apiFetch<ScrapeRun>(`/scrape/status/${id}`);
        setRun(updated);
        if (!["pending", "running", "stopping"].includes(updated.status)) {
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to stop");
    } finally {
      setStopping(false);
    }
  }

  if (error) return <p className="text-red-600">{error}</p>;
  if (!run) return <p>Loading run…</p>;

  const scrapeCountries = (run.config?.countries as string[] | undefined) || [];
  const completedCountries = run.countries_completed || [];
  const countryChoices = [
    ...new Set([...completedCountries, ...scrapeCountries, run.current_country].filter(Boolean)),
  ] as string[];
  const totalCountries = scrapeCountries.length || 1;
  const done = completedCountries.length;
  const pct = Math.round((done / totalCountries) * 100);
  const selectedCountry = viewCountry || run.current_country || countryChoices[0] || "";

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Live progress</h1>
        {["running", "pending", "stopping"].includes(run.status) && (
          <button
            onClick={stopRun}
            disabled={stopping}
            className="btn-primary bg-red-600 hover:bg-red-700 disabled:opacity-50"
          >
            {stopping || run.status === "stopping" ? "Stopping…" : "Stop scrape"}
          </button>
        )}
      </div>

      <div className="card mb-6">
        <div className="mb-2 flex justify-between text-sm">
          <span className="capitalize font-medium">{run.status}</span>
          <span>{pct}% countries</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-gray-200">
          <div
            className="h-full bg-accent transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <p>
            <span className="text-github-light">Current country:</span>{" "}
            {run.current_country || "—"}
          </p>
          <p>
            <span className="text-github-light">Users found:</span> {run.total_users_found}
          </p>
          <p>
            <span className="text-github-light">Rate limit left:</span>{" "}
            {run.rate_limit_remaining ?? "—"}
          </p>
          <p>
            <span className="text-github-light">ETA (sec):</span>{" "}
            {run.estimated_seconds_remaining ?? "—"}
          </p>
        </div>
        {run.last_error && (
          <p className="mt-4 text-sm text-red-600">Error: {run.last_error}</p>
        )}
      </div>

      {countryChoices.length > 0 && (
        <div className="card mb-6">
          <h2 className="mb-3 font-medium">View results by country</h2>
          <div className="flex flex-wrap items-center gap-3">
            <select
              className="input max-w-[240px]"
              value={selectedCountry}
              onChange={(e) => setViewCountry(e.target.value)}
            >
              {countryChoices.map((c) => (
                <option key={c} value={c}>
                  {c}
                  {completedCountries.includes(c) ? " ✓" : run.current_country === c ? " (active)" : ""}
                </option>
              ))}
            </select>
            {selectedCountry && (
              <Link
                href={`/users?country=${encodeURIComponent(selectedCountry)}`}
                className="btn-secondary"
              >
                View users from {selectedCountry}
              </Link>
            )}
          </div>
          {completedCountries.length > 0 && (
            <p className="mt-2 text-sm text-github-light">
              Completed: {completedCountries.join(", ")}
            </p>
          )}
        </div>
      )}

      <div className="card">
        <h2 className="mb-4 font-medium">Logs</h2>
        <div className="max-h-96 overflow-y-auto font-mono text-xs">
          {(run.log_lines || []).slice(-100).map((line, i) => (
            <div key={i} className="border-b border-gray-100 py-1">
              <span className="text-github-light">{line.ts}</span> {line.message}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
