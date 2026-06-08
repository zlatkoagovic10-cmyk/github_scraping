"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ScrapeRun } from "@/lib/api";

type CountryOption = { country: string; count: number };

type Dashboard = {
  total_users: number;
  active_runs: number;
  active_tokens: number;
  last_run: ScrapeRun | null;
};

export default function DashboardPage() {
  const [stats, setStats] = useState<Dashboard | null>(null);
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [viewCountry, setViewCountry] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiFetch<Dashboard>("/scrape/dashboard")
      .then((data) => {
        if (!cancelled) setStats(data);
      })
      .catch((e) => {
        if (!cancelled && e?.name !== "ApiAuthError") setError(e.message);
      });
    apiFetch<{ countries: CountryOption[] }>("/users/countries")
      .then((data) => {
        if (!cancelled) setCountries(data.countries);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function stopRun(id: string) {
    try {
      await apiFetch<ScrapeRun>(`/scrape/stop/${id}`, { method: "POST" });
    } catch {
      /* may already be stopping */
    }
    for (let i = 0; i < 24; i++) {
      const run = await apiFetch<ScrapeRun>(`/scrape/status/${id}`);
      if (!["pending", "running", "stopping"].includes(run.status)) {
        const d = await apiFetch<Dashboard>("/scrape/dashboard");
        setStats(d);
        return;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    const d = await apiFetch<Dashboard>("/scrape/dashboard");
    setStats(d);
  }

  if (error) return <p className="text-red-600">{error}</p>;
  if (!stats) return <p>Loading dashboard…</p>;

  const run = stats.last_run;
  const isActive = run && ["pending", "running", "stopping"].includes(run.status);

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Overview of scraping activity and stored users</p>
        </div>
        <Link href="/scrape/new" className="btn-primary">
          New Scrape
        </Link>
      </div>

      {countries.length > 0 && (
        <div className="card mb-6">
          <h2 className="mb-3 font-medium">Users by country</h2>
          <div className="flex flex-wrap items-center gap-3">
            <select
              className="input max-w-[260px]"
              value={viewCountry}
              onChange={(e) => setViewCountry(e.target.value)}
            >
              <option value="">Select a country…</option>
              {countries.map((c) => (
                <option key={c.country} value={c.country}>
                  {c.country} ({c.count.toLocaleString()} users)
                </option>
              ))}
            </select>
            {viewCountry && (
              <Link
                href={`/users?country=${encodeURIComponent(viewCountry)}`}
                className="btn-secondary"
              >
                View {viewCountry} users
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <div className="card">
          <p className="text-sm text-github-light">Total users</p>
          <p className="text-3xl font-semibold">{stats.total_users.toLocaleString()}</p>
        </div>
        <div className="card">
          <p className="text-sm text-github-light">Active runs</p>
          <p className="text-3xl font-semibold">{stats.active_runs}</p>
        </div>
        <div className="card">
          <p className="text-sm text-github-light">Active tokens</p>
          <p className="text-3xl font-semibold">{stats.active_tokens}</p>
        </div>
      </div>

      {run && (
        <div className="card">
          <h2 className="mb-4 text-lg font-medium">Last run</h2>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p>
              <span className="text-github-light">Status:</span>{" "}
              <span className="font-medium capitalize">{run.status}</span>
            </p>
            <p>
              <span className="text-github-light">Users found:</span> {run.total_users_found}
            </p>
            <p>
              <span className="text-github-light">Country:</span>{" "}
              {run.current_country || "—"}
            </p>
            <p>
              <span className="text-github-light">Rate limit:</span>{" "}
              {run.rate_limit_remaining ?? "—"}
            </p>
          </div>
          <div className="mt-4 flex gap-3">
            <Link href={`/scrape/${run.id}`} className="btn-secondary">
              View progress
            </Link>
            {isActive && (
              <button onClick={() => stopRun(run.id)} className="btn-primary bg-red-600 hover:bg-red-700">
                Stop run
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
