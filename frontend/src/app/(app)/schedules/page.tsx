"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Schedule } from "@/lib/types";
export default function SchedulesPage() {
  const [jobs, setJobs] = useState<Schedule[]>([]);
  const [name, setName] = useState("Weekly scrape");
  const [cron, setCron] = useState("0 2 * * 1");
  const [error, setError] = useState("");

  function load() {
    apiFetch<Schedule[]>("/schedule").then(setJobs);
  }

  useEffect(() => {
    load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/schedule", {
        method: "POST",
        body: JSON.stringify({
          name,
          cron_expression: cron,
          active: true,
          config: {
            countries: ["US", "India", "UK"],
            max_per_location: 100,
            follower_buckets: ["10..99", "100..999"],
            date_buckets: ["2020-01-01..2022-12-31", "2023-01-01..2025-12-31"],
          },
        }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  async function toggle(id: string, active: boolean) {
    await apiFetch(`/schedule/${id}/toggle?active=${active}`, { method: "PATCH" });
    load();
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Schedules</h1>

      <form onSubmit={create} className="card mb-8 max-w-lg">
        <h2 className="mb-4 font-medium">Create schedule</h2>
        <input className="input mb-3" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="mb-1 block text-sm text-github-light">Cron (e.g. 0 2 * * 1 = Mon 2am)</label>
        <input className="input mb-4" value={cron} onChange={(e) => setCron(e.target.value)} />
        <p className="mb-4 text-xs text-github-light">
          Default config: US, India, UK — max 100/location. Edit in API/DB for custom buckets.
        </p>
        <button type="submit" className="btn-primary">
          Create
        </button>
        {error && <p className="mt-2 text-red-600">{error}</p>}
      </form>

      <div className="space-y-4">
        {jobs.map((j) => (
          <div key={j.id} className="card">
            <div className="flex justify-between">
              <div>
                <p className="font-medium">{j.name}</p>
                <p className="text-sm text-github-light">{j.cron_expression}</p>
                <p className="text-sm">
                  Next: {j.next_run_at ? new Date(j.next_run_at).toLocaleString() : "—"}
                </p>
              </div>
              <button
                onClick={() => toggle(j.id, !j.active)}
                className="btn-secondary h-fit"
              >
                {j.active ? "Disable" : "Enable"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
