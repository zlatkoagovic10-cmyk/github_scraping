"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatFileSize, releaseDownloadHref } from "@/lib/public-api";

type Release = {
  id: string;
  version: string;
  title: string;
  description?: string | null;
  install_instructions?: string | null;
  file_name: string;
  file_size: number;
  is_example: boolean;
  download_count: number;
  created_at?: string;
  download_url?: string | null;
};

export default function ReleasesPage() {
  const [items, setItems] = useState<Release[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [uploading, setUploading] = useState(false);

  const [version, setVersion] = useState("1.0.0");
  const [title, setTitle] = useState("GitHub Scraper Client");
  const [description, setDescription] = useState("");
  const [installInstructions, setInstallInstructions] = useState(
    "1. Download the ZIP\n2. Extract all files\n3. Open Chrome → chrome://extensions\n4. Enable Developer mode\n5. Click Load unpacked and choose the extracted folder\n6. Open the extension options and set your server URL to this site"
  );
  const [setAsExample, setSetAsExample] = useState(true);
  const [file, setFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch<Release[]>("/releases");
      setItems(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load releases");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Choose a ZIP or installer file");
      return;
    }
    setUploading(true);
    setError("");
    setMsg("");
    try {
      const { getAccessToken } = await import("@/lib/auth-session");
      const token = await getAccessToken();
      const body = new FormData();
      body.append("file", file);
      body.append("version", version);
      body.append("title", title);
      if (description) body.append("description", description);
      if (installInstructions) body.append("install_instructions", installInstructions);
      body.append("set_as_example_upload", setAsExample ? "true" : "false");

      const { getApiUploadBaseUrl } = await import("@/lib/api-url");
      const uploadBase = getApiUploadBaseUrl();
      const res = await fetch(`${uploadBase}/releases`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(typeof err.detail === "string" ? err.detail : "Upload failed");
      }
      await res.json();
      setMsg(setAsExample ? "Uploaded and set as the public example download." : "Uploaded.");
      setFile(null);
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Upload failed";
      setError(
        msg.includes("Failed to fetch")
          ? `${msg} — Ensure the backend is running on port 8000 and Windows Firewall allows it.`
          : msg
      );
    } finally {
      setUploading(false);
    }
  }

  async function makeExample(id: string) {
    setError("");
    try {
      await apiFetch(`/releases/${id}/example`, { method: "PATCH" });
      setMsg("This release is now the example download on login/register.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to set example");
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this release and its file from the server?")) return;
    try {
      await apiFetch(`/releases/${id}`, { method: "DELETE" });
      setMsg("Release deleted.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  }

  return (
    <div>
      <h1 className="page-title">Releases</h1>
      <p className="page-subtitle mb-8">
        Upload client programs or browser extensions. The <strong>example</strong> release appears on
        login/register as &quot;Download the program as an example before signing up.&quot; Large
        files upload directly to the API (port 8000) to avoid proxy limits.
      </p>

      {error && <p className="alert-error mb-4">{error}</p>}
      {msg && <p className="alert-success mb-4">{msg}</p>}

      <div className="card mb-8">
        <h2 className="mb-4 text-lg font-semibold text-github">Upload new release</h2>
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Version</label>
              <input
                className="input"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">Title</label>
              <input
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="label">Short description</label>
            <input
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Shown on login page"
            />
          </div>
          <div>
            <label className="label">Installation steps</label>
            <textarea
              className="input min-h-[120px]"
              value={installInstructions}
              onChange={(e) => setInstallInstructions(e.target.value)}
            />
          </div>
          <div>
            <label className="label">File (ZIP recommended, up to 150 MB)</label>
            <input
              type="file"
              className="input"
              accept=".zip,.crx,.xpi,application/zip,application/octet-stream"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              required
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={setAsExample}
              onChange={(e) => setSetAsExample(e.target.checked)}
            />
            Set as the public example download immediately
          </label>
          <button type="submit" className="btn-primary" disabled={uploading}>
            {uploading ? "Uploading…" : "Upload release"}
          </button>
        </form>
      </div>

      <h2 className="mb-3 text-lg font-semibold text-github">Published releases</h2>
      {loading ? (
        <p className="text-sm text-github-light">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-github-light">No releases yet.</p>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="w-full text-sm">
            <thead className="border-b border-surface-border bg-surface-subtle text-left">
              <tr>
                <th className="px-3 py-2">Version</th>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2">File</th>
                <th className="px-3 py-2">Downloads</th>
                <th className="px-3 py-2">Example</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="border-b">
                  <td className="px-3 py-2 font-medium">{r.version}</td>
                  <td className="px-3 py-2">{r.title}</td>
                  <td className="px-3 py-2 text-xs">
                    {r.file_name}
                    <br />
                    <span className="text-github-light">{formatFileSize(r.file_size)}</span>
                  </td>
                  <td className="px-3 py-2">{r.download_count}</td>
                  <td className="px-3 py-2">
                    {r.is_example ? (
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800">
                        Active example
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="text-accent text-xs hover:underline"
                        onClick={() => makeExample(r.id)}
                      >
                        Set as example
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2 space-x-2">
                    {r.download_url && (
                      <a
                        href={releaseDownloadHref(
                          r.is_example ? "/releases/example/download" : `/releases/${r.id}/download`
                        )}
                        className="text-accent text-xs hover:underline"
                      >
                        Download
                      </a>
                    )}
                    <button
                      type="button"
                      className="text-red-600 text-xs hover:underline"
                      onClick={() => remove(r.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
