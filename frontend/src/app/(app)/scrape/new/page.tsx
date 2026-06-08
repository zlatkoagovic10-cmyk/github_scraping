"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import {
  DATE_BUCKETS,
  DEFAULT_COUNTRIES,
  FOLLOWER_BUCKETS,
} from "@/lib/countries";

const SORT_OPTIONS = [
  { value: "joined", label: "Join date" },
  { value: "followers", label: "Followers" },
  { value: "repositories", label: "Repositories" },
] as const;

export default function NewScrapePage() {
  const router = useRouter();
  const [countries, setCountries] = useState<string[]>(["US", "India", "UK"]);
  const [maxPerLocation, setMaxPerLocation] = useState(100);
  const [usePresetBuckets, setUsePresetBuckets] = useState(false);
  const [joinDateStart, setJoinDateStart] = useState("2014-01-01");
  const [joinDateEnd, setJoinDateEnd] = useState("2025-12-31");
  const [searchSort, setSearchSort] = useState<"joined" | "followers" | "repositories">("joined");
  const [searchOrder, setSearchOrder] = useState<"asc" | "desc">("desc");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const bucketPreview = useMemo(() => {
    if (usePresetBuckets) return DATE_BUCKETS.join(", ");
    if (!joinDateStart || !joinDateEnd) return "—";
    if (joinDateStart > joinDateEnd) return "End date must be after start date";
    return `${joinDateStart} → ${joinDateEnd} (split into ~3-year GitHub search buckets)`;
  }, [usePresetBuckets, joinDateStart, joinDateEnd]);

  function toggleCountry(c: string) {
    setCountries((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    );
  }

  async function startScrape() {
    if (countries.length === 0) {
      setError("Select at least one country");
      return;
    }
    if (!usePresetBuckets && joinDateStart > joinDateEnd) {
      setError("Join date end must be on or after start");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const config: Record<string, unknown> = {
        countries,
        max_per_location: maxPerLocation || null,
        follower_buckets: FOLLOWER_BUCKETS,
        search_sort: searchSort,
        search_order: searchOrder,
        email_only: true,
        use_email_search_hint: true,
      };

      if (usePresetBuckets) {
        config.date_buckets = DATE_BUCKETS;
      } else {
        config.join_date_start = joinDateStart;
        config.join_date_end = joinDateEnd;
        config.date_buckets = [];
      }

      const run = await apiFetch<{ id: string }>("/scrape/start", {
        method: "POST",
        body: JSON.stringify({ config }),
      });
      router.push(`/scrape/${run.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1 className="mb-2 text-2xl font-semibold">New Scrape</h1>
      <p className="mb-6 text-sm text-github-light">
        Fast mode: GraphQL loads 50 profiles per request; public-email API is skipped when
        the bio already contains an email. Search tries <code className="text-xs">in:email</code>{" "}
        first, then broadens automatically. Only real contact emails are saved.
      </p>

      <div className="card mb-6">
        <h2 className="mb-4 font-medium">Countries</h2>
        <div className="flex flex-wrap gap-2">
          {DEFAULT_COUNTRIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => toggleCountry(c)}
              className={
                countries.includes(c)
                  ? "rounded-full bg-accent px-3 py-1 text-xs text-white"
                  : "rounded-full border border-gray-300 px-3 py-1 text-xs"
              }
            >
              {c}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mt-3 text-sm text-accent"
          onClick={() => setCountries([...DEFAULT_COUNTRIES])}
        >
          Select all
        </button>
      </div>

      <div className="card mb-6">
        <h2 className="mb-4 font-medium">Join date range (GitHub account created)</h2>
        <label className="mb-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={usePresetBuckets}
            onChange={(e) => setUsePresetBuckets(e.target.checked)}
          />
          Use preset 6 buckets (2008–2025) instead of custom range
        </label>
        {!usePresetBuckets && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm text-github-light">From</label>
              <input
                type="date"
                className="input"
                value={joinDateStart}
                min="2008-01-01"
                max={joinDateEnd}
                onChange={(e) => setJoinDateStart(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-github-light">To</label>
              <input
                type="date"
                className="input"
                value={joinDateEnd}
                min={joinDateStart}
                max="2025-12-31"
                onChange={(e) => setJoinDateEnd(e.target.value)}
              />
            </div>
          </div>
        )}
        <p className="mt-3 text-xs text-github-light">Buckets: {bucketPreview}</p>
      </div>

      <div className="card mb-6">
        <h2 className="mb-4 font-medium">Search order (GitHub results)</h2>
        <p className="mb-3 text-sm text-github-light">
          How GitHub orders users in each search query before profiles are fetched.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm text-github-light">Sort by</label>
            <select
              className="input"
              value={searchSort}
              onChange={(e) =>
                setSearchSort(e.target.value as "joined" | "followers" | "repositories")
              }
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm text-github-light">Direction</label>
            <select
              className="input"
              value={searchOrder}
              onChange={(e) => setSearchOrder(e.target.value as "asc" | "desc")}
            >
              <option value="desc">Decreasing (high → low / newest first)</option>
              <option value="asc">Increasing (low → high / oldest first)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="card mb-6">
        <label className="mb-2 block font-medium">
          Max users per location: {maxPerLocation}
        </label>
        <input
          type="range"
          min={10}
          max={1000}
          step={10}
          value={maxPerLocation}
          onChange={(e) => setMaxPerLocation(Number(e.target.value))}
          className="w-full"
        />
      </div>

      {error && <p className="mb-4 text-red-600">{error}</p>}

      <button onClick={startScrape} className="btn-primary" disabled={loading}>
        {loading ? "Starting…" : "Start scrape"}
      </button>
    </div>
  );
}
