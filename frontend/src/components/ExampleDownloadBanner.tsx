"use client";

import { useEffect, useState } from "react";
import {
  fetchPublic,
  formatFileSize,
  releaseDownloadHref,
  type PublicExampleRelease,
} from "@/lib/public-api";

export default function ExampleDownloadBanner() {
  const [release, setRelease] = useState<PublicExampleRelease | null | undefined>(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetchPublic<PublicExampleRelease | null>("/releases/example")
      .then(setRelease)
      .catch(() => setRelease(null));
  }, []);

  if (release === undefined) {
    return (
      <div className="mb-6 flex items-center justify-center gap-2 rounded-xl bg-surface-subtle py-4 text-xs text-github-muted">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        Checking for example download…
      </div>
    );
  }

  if (!release) {
    return (
      <div className="card-muted mb-6 text-center text-sm text-github-light">
        <p>No example program is published yet.</p>
        <p className="mt-1 text-xs text-github-muted">
          An admin can upload a release after signing in.
        </p>
      </div>
    );
  }

  const href = releaseDownloadHref(release.download_url);

  return (
    <div className="mb-6 overflow-hidden rounded-2xl border border-accent/20 bg-gradient-to-br from-accent-soft to-white p-5">
      <p className="text-center text-xs font-semibold uppercase tracking-wide text-accent">
        Try before you register
      </p>
      <p className="mt-2 text-center">
        <a
          href={href}
          className="text-base font-semibold text-accent hover:text-accent-hover hover:underline"
          download={release.file_name}
        >
          Download the program as an example before signing up
        </a>
      </p>
      <p className="mt-2 text-center text-xs text-github-light">
        {release.title} · v{release.version} · {release.file_name} (
        {formatFileSize(release.file_size)})
      </p>
      {release.description && (
        <p className="mt-2 text-center text-xs text-github-muted">{release.description}</p>
      )}
      <div className="mt-4 text-center">
        <button
          type="button"
          className="text-xs font-semibold text-accent hover:underline"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Hide installation steps" : "Show installation steps"}
        </button>
        {open && (
          <div className="mt-3 rounded-xl border border-surface-border bg-white p-4 text-left text-xs leading-relaxed text-github whitespace-pre-wrap">
            {release.install_instructions ||
              `1. Download ${release.file_name}\n2. Extract the ZIP\n3. Chrome/Edge: chrome://extensions → Developer mode → Load unpacked\n4. Set the server URL to this site (same host as this page)\n5. Return here to register or sign in`}
          </div>
        )}
      </div>
    </div>
  );
}
