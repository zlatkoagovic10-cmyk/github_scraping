"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";

const links = [
  { href: "/", label: "Dashboard" },
  { href: "/scrape/new", label: "Scrape" },
  { href: "/users", label: "Users" },
  { href: "/extension-access", label: "Program users" },
  { href: "/releases", label: "Releases" },
  { href: "/tokens", label: "Tokens" },
  { href: "/schedules", label: "Schedules" },
  { href: "/logs", label: "Logs" },
];

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-surface-border/80 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
              G
            </span>
            <span className="hidden font-semibold text-github sm:inline">GitHub Scraper</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {links.map((l) => {
              const active = pathname === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={
                    active
                      ? "rounded-lg bg-accent-soft px-3 py-2 text-sm font-semibold text-accent"
                      : "rounded-lg px-3 py-2 text-sm font-medium text-github-light transition hover:bg-slate-100 hover:text-github"
                  }
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="input max-w-[140px] py-2 text-xs md:hidden"
            value={pathname}
            onChange={(e) => router.push(e.target.value)}
            aria-label="Navigate"
          >
            {links.map((l) => (
              <option key={l.href} value={l.href}>
                {l.label}
              </option>
            ))}
          </select>
          <button type="button" onClick={signOut} className="btn-ghost text-github-light">
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
