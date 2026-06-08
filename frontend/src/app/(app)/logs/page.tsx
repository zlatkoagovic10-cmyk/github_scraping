"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ScrapeRun } from "@/lib/api";

export default function LogsPage() {
  const [runs, setRuns] = useState<ScrapeRun[]>([]);

  useEffect(() => {
    apiFetch<ScrapeRun[]>("/scrape/runs?limit=100").then(setRuns);
  }, []);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Scrape logs</h1>
      <div className="space-y-4">
        {runs.map((run) => (
          <div key={run.id} className="card">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-medium capitalize">{run.status}</p>
                <p className="text-sm text-github-light">
                  {run.started_at
                    ? new Date(run.started_at).toLocaleString()
                    : "Not started"}{" "}
                  — {run.total_users_found} users
                </p>
                {run.last_error && (
                  <p className="mt-2 text-sm text-red-600">{run.last_error}</p>
                )}
                <p className="mt-2 text-xs text-github-light">
                  Countries: {(run.countries_completed || []).join(", ") || "—"}
                </p>
              </div>
              <Link href={`/scrape/${run.id}`} className="btn-secondary">
                Details
              </Link>
            </div>
            {(run.log_lines || []).slice(-5).map((l, i) => (
              <p key={i} className="mt-1 font-mono text-xs text-github-light">
                {l.message}
              </p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
