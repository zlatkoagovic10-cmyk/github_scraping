"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { AUTH_TIMEOUT_MS, withAuthTimeout } from "@/lib/auth-timeout";
import Navbar from "./Navbar";

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("Loading…");

  useEffect(() => {
    let cancelled = false;

    async function check() {
      const supabase = createClient();

      try {
        const { data: sessionData, error: sessionError } = await withAuthTimeout(
          supabase.auth.getSession(),
          AUTH_TIMEOUT_MS,
          "Session check"
        );

        if (cancelled) return;

        if (sessionError || !sessionData.session?.user) {
          router.replace("/login");
          return;
        }

        const expiresAt = sessionData.session.expires_at ?? 0;
        const now = Math.floor(Date.now() / 1000);
        if (expiresAt - now < 120) {
          try {
            await withAuthTimeout(
              supabase.auth.refreshSession(),
              AUTH_TIMEOUT_MS,
              "Session refresh"
            );
          } catch {
            /* use existing session if refresh fails on LAN */
          }
        }

        const { data, error } = await withAuthTimeout(
          supabase.auth.getUser(),
          AUTH_TIMEOUT_MS,
          "User check"
        );

        if (cancelled) return;

        if (error || !data.user) {
          router.replace("/login");
          return;
        }

        if (data.user.app_metadata?.role !== "admin") {
          router.replace("/login?error=not_admin");
          return;
        }

        setReady(true);
      } catch {
        if (cancelled) return;
        setMessage("Auth check failed. Redirecting to sign in…");
        router.replace("/login");
      }
    }

    check();

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!ready) {
    return (
      <div className="app-shell flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          <p className="text-sm text-github-light">{message}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
