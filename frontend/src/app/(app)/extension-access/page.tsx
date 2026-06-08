"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type AccessRequest = {
  id: string;
  ownerIp: string;
  operatorLabel: string;
  status: string;
  requestedAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  notes?: string;
};

type Tab = "server" | "openai";

function RequestTable({
  requests,
  loading,
  emptyLabel,
  onReview,
}: {
  requests: AccessRequest[];
  loading: boolean;
  emptyLabel: string;
  onReview: (id: string, approve: boolean) => void;
}) {
  if (loading) {
    return <p className="text-sm text-github-light">Loading…</p>;
  }
  if (requests.length === 0) {
    return <p className="text-sm text-github-light">{emptyLabel}</p>;
  }
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-surface-border text-github-light">
          <th className="py-2 pr-4">Operator</th>
          <th className="py-2 pr-4">IP</th>
          <th className="py-2 pr-4">Status</th>
          <th className="py-2 pr-4">Requested</th>
          <th className="py-2">Actions</th>
        </tr>
      </thead>
      <tbody>
        {requests.map((r) => (
          <tr key={r.id} className="border-b border-surface-border/60">
            <td className="py-3 pr-4">{r.operatorLabel || "—"}</td>
            <td className="py-3 pr-4 font-mono text-xs">{r.ownerIp}</td>
            <td className="py-3 pr-4">
              <span
                className={
                  r.status === "approved"
                    ? "text-emerald-700"
                    : r.status === "rejected"
                      ? "text-red-700"
                      : "text-amber-700"
                }
              >
                {r.status}
              </span>
            </td>
            <td className="py-3 pr-4 text-github-light">
              {r.requestedAt
                ? new Date(r.requestedAt).toLocaleString()
                : "—"}
            </td>
            <td className="py-3">
              {r.status === "pending" ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-primary py-1.5 text-xs"
                    onClick={() => onReview(r.id, true)}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn-secondary py-1.5 text-xs"
                    onClick={() => onReview(r.id, false)}
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <span className="text-github-light text-xs">
                  {r.reviewedBy ? `by ${r.reviewedBy}` : ""}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ExtensionAccessPage() {
  const [tab, setTab] = useState<Tab>("server");
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"pending" | "all">("pending");

  const listPath =
    tab === "server"
      ? "/extension/join/requests"
      : "/extension/ai/access/requests";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = filter === "pending" ? "?status=pending" : "";
      const data = await apiFetch<{ requests: AccessRequest[] }>(
        `${listPath}${q}`
      );
      setRequests(data.requests || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load requests");
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [filter, listPath]);

  useEffect(() => {
    load();
  }, [load]);

  async function review(id: string, approve: boolean) {
    const notes = approve
      ? ""
      : window.prompt("Rejection reason (optional):") || "";
    const action = approve ? "approve" : "reject";
    const base =
      tab === "server"
        ? `/extension/join/requests/${id}`
        : `/extension/ai/access/requests/${id}`;
    try {
      await apiFetch(`${base}/${action}`, {
        method: "POST",
        body: JSON.stringify({ notes }),
      });
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Action failed");
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Program users</h1>
          <p className="page-subtitle">
            Approve Chrome extension operators: server access (archive browse)
            and OpenAI access (GPT in AI Analysis).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            className="input max-w-[180px]"
            value={filter}
            onChange={(e) => setFilter(e.target.value as "pending" | "all")}
          >
            <option value="pending">Pending only</option>
            <option value="all">All requests</option>
          </select>
          <button type="button" className="btn-secondary" onClick={load}>
            Refresh
          </button>
        </div>
      </div>

      <div className="mb-4 flex gap-2 border-b border-surface-border">
        <button
          type="button"
          className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
            tab === "server"
              ? "border-github-accent text-github-fg"
              : "border-transparent text-github-light hover:text-github-fg"
          }`}
          onClick={() => setTab("server")}
        >
          Server access
        </button>
        <button
          type="button"
          className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
            tab === "openai"
              ? "border-github-accent text-github-fg"
              : "border-transparent text-github-light hover:text-github-fg"
          }`}
          onClick={() => setTab("openai")}
        >
          OpenAI access
        </button>
      </div>

      {error && <p className="alert-error mb-4">{error}</p>}

      <div className="card overflow-x-auto">
        <RequestTable
          requests={requests}
          loading={loading}
          emptyLabel={
            tab === "server"
              ? "No server join requests."
              : "No OpenAI access requests."
          }
          onReview={review}
        />
      </div>
    </div>
  );
}
