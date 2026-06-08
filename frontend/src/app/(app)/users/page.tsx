"use client";



import dynamic from "next/dynamic";

import { Suspense, useCallback, useEffect, useState } from "react";

import { useSearchParams } from "next/navigation";

import { apiFetch } from "@/lib/api";

import { getApiBaseUrl } from "@/lib/api-url";

import { GitHubUser } from "@/lib/types";

import { DEFAULT_COUNTRIES } from "@/lib/countries";

import { GITHUB_USER_COLUMN_DEFS } from "@/lib/ag-grid-columns";



const UsersDataGrid = dynamic(() => import("@/components/UsersDataGrid"), {

  ssr: false,

  loading: () => (

    <div
      className="ag-material-demo flex items-center justify-center font-roboto text-sm text-[rgba(0,0,0,0.54)]"
      style={{ height: "72vh", minHeight: 480 }}
    >
      Loading data grid…
    </div>

  ),

});



type CountryOption = { country: string; count: number };



const SORT_FIELDS = [

  { value: "last_scraped_at", label: "Last scraped" },

  { value: "followers", label: "Followers" },

  { value: "created_at", label: "Joined GitHub" },

  { value: "public_repos", label: "Public repos" },

  { value: "login", label: "Login" },

];



const PAGE_SIZE_OPTIONS = [

  { value: "50", label: "50 per page" },

  { value: "100", label: "100 per page" },

  { value: "200", label: "200 per page" },

  { value: "500", label: "500 per page" },

  { value: "all", label: "Show all in database" },

];

/** Supabase/PostgREST returns at most 1000 rows per request. */
const API_BATCH_SIZE = 1000;



function buildQueryParams(

  page: number,

  pageSize: number,

  sortBy: string,

  sortOrder: string,

  filters: Record<string, string | undefined>

) {

  const params = new URLSearchParams({

    page: String(page),

    page_size: String(pageSize),

    sort_by: sortBy,

    sort_order: sortOrder,

  });

  if (filters.search) params.set("search", filters.search);

  if (filters.country) params.set("country", filters.country);

  if (filters.followersMin) params.set("followers_min", filters.followersMin);

  if (filters.createdAfter) params.set("created_after", filters.createdAfter);

  if (filters.createdBefore) params.set("created_before", filters.createdBefore);

  if (filters.hasEmail === "yes") params.set("has_email", "true");

  if (filters.hasEmail === "no") params.set("has_email", "false");

  if (filters.hasBio === "yes") params.set("has_bio", "true");

  if (filters.hasBio === "no") params.set("has_bio", "false");

  return params;

}



function UsersPageContent() {

  const searchParams = useSearchParams();

  const [items, setItems] = useState<GitHubUser[]>([]);

  const [total, setTotal] = useState(0);

  const [page, setPage] = useState(1);

  const [pageSizeMode, setPageSizeMode] = useState("all");

  const [search, setSearch] = useState("");

  const [gridQuickFilter, setGridQuickFilter] = useState("");

  const [country, setCountry] = useState(searchParams.get("country") || "");

  const [countryOptions, setCountryOptions] = useState<CountryOption[]>([]);

  const [followersMin, setFollowersMin] = useState("");

  const [createdAfter, setCreatedAfter] = useState("");

  const [createdBefore, setCreatedBefore] = useState("");

  const [sortBy, setSortBy] = useState("last_scraped_at");

  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const [hasEmail, setHasEmail] = useState("yes");

  const [hasBio, setHasBio] = useState("");

  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState("");

  const [enriching, setEnriching] = useState(false);

  const [enrichMsg, setEnrichMsg] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);



  const filters = {

    search,

    country,

    followersMin,

    createdAfter,

    createdBefore,

    hasEmail,

    hasBio,

  };



  const showAll = pageSizeMode === "all";

  const pageSize = showAll ? API_BATCH_SIZE : parseInt(pageSizeMode, 10) || 50;



  useEffect(() => {

    const fromUrl = searchParams.get("country");

    if (fromUrl !== null) setCountry(fromUrl);

  }, [searchParams]);



  useEffect(() => {

    apiFetch<{ countries: CountryOption[] }>("/users/countries")

      .then((data) => setCountryOptions(data.countries))

      .catch(() => setCountryOptions([]));

  }, [refreshKey]);



  const loadUsers = useCallback(async () => {

    setLoading(true);

    setLoadError("");

    try {

      if (showAll) {

        const countParams = buildQueryParams(1, 1, sortBy, sortOrder, filters);

        const meta = await apiFetch<{ items: GitHubUser[]; total: number }>(

          `/users?${countParams}`

        );

        const totalRows = meta.total;

        if (totalRows === 0) {

          setItems([]);

          setTotal(0);

          return;

        }

        const allItems: GitHubUser[] = [];

        const totalPages = Math.ceil(totalRows / API_BATCH_SIZE);

        for (let p = 1; p <= totalPages; p++) {

          const batchParams = buildQueryParams(

            p,

            API_BATCH_SIZE,

            sortBy,

            sortOrder,

            filters

          );

          const batch = await apiFetch<{ items: GitHubUser[]; total: number }>(

            `/users?${batchParams}`

          );

          allItems.push(...(batch.items || []));

          if ((batch.items || []).length < API_BATCH_SIZE) break;

        }

        setItems(allItems);

        setTotal(totalRows);

      } else {

        const params = buildQueryParams(page, pageSize, sortBy, sortOrder, filters);

        const data = await apiFetch<{ items: GitHubUser[]; total: number }>(

          `/users?${params}`

        );

        setItems(data.items);

        setTotal(data.total);

      }

    } catch (e) {

      setLoadError(e instanceof Error ? e.message : "Failed to load users");

      setItems([]);

      setTotal(0);

    } finally {

      setLoading(false);

    }

  }, [

    page,

    pageSize,

    showAll,

    sortBy,

    sortOrder,

    search,

    country,

    followersMin,

    createdAfter,

    createdBefore,

    hasEmail,

    hasBio,

  ]);



  useEffect(() => {

    loadUsers();

  }, [loadUsers, refreshKey]);



  useEffect(() => {

    if (showAll) setPage(1);

  }, [showAll, country, search, followersMin, createdAfter, createdBefore, hasEmail, hasBio, sortBy, sortOrder]);



  async function enrichProfiles() {

    setEnriching(true);

    setEnrichMsg("");

    try {

      const q = country ? `?limit=500&country=${encodeURIComponent(country)}` : "?limit=500";

      const res = await apiFetch<{

        updated: number;

        with_email: number;

        with_description: number;

        note: string;

      }>(`/users/enrich${q}`, { method: "POST" });

      setEnrichMsg(

        `Updated ${res.updated} users — ${res.with_email} with email, ${res.with_description} with description. ${res.note}`

      );

      setRefreshKey((k) => k + 1);

    } catch (e) {

      setEnrichMsg(e instanceof Error ? e.message : "Enrich failed");

    } finally {

      setEnriching(false);

    }

  }



  async function exportData(format: "csv" | "json") {

    const { getAccessToken } = await import("@/lib/auth-session");

    const token = await getAccessToken();

    const url = `${getApiBaseUrl()}/users/export?format=${format}${

      country ? `&country=${encodeURIComponent(country)}` : ""

    }`;

    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

    const blob = await res.blob();

    const a = document.createElement("a");

    a.href = URL.createObjectURL(blob);

    a.download = `github_users.${format}`;

    a.click();

  }



  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(total / pageSize));



  return (

    <div className="users-material-page">

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">

        <div>

          <h1 className="page-title">Users</h1>

          <p className="page-subtitle">
            Material theme table with column panel, filters, and outreach actions — based on{" "}
            <a
              href="https://www.ag-grid.com/example/?theme=material"
              target="_blank"
              rel="noreferrer"
              className="text-[#3f51b5] hover:underline"
            >
              ag-grid.com/example
            </a>
            . Use <strong>Send</strong> to open Gmail/Outlook compose for archived emails.
          </p>

        </div>

        <div className="flex flex-wrap gap-2">

          <button

            onClick={enrichProfiles}

            className="btn-secondary"

            disabled={enriching}

            title="Re-fetch full profile data from GitHub"

          >

            {enriching ? "Enriching…" : "Refresh profiles"}

          </button>

          <button onClick={() => exportData("csv")} className="btn-secondary">

            Export CSV (server)

          </button>

          <button onClick={() => exportData("json")} className="btn-secondary">

            Export JSON

          </button>

        </div>

      </div>



      <div className="card mb-6 space-y-4">

        <h2 className="font-medium">Filters</h2>

        <div className="flex flex-wrap gap-4">

          <input

            className="input max-w-xs"

            placeholder="Search login, name, location…"

            value={search}

            onChange={(e) => {

              setSearch(e.target.value);

              setPage(1);

            }}

          />

          <select

            className="input max-w-[220px]"

            value={country}

            onChange={(e) => {

              setCountry(e.target.value);

              setPage(1);

            }}

            title="Filter by scrape country — choose All countries for full database"

          >

            <option value="">All countries (full database)</option>

            {countryOptions.length > 0

              ? countryOptions.map((c) => (

                  <option key={c.country} value={c.country}>

                    {c.country} ({c.count.toLocaleString()})

                  </option>

                ))

              : DEFAULT_COUNTRIES.map((c) => (

                  <option key={c} value={c}>

                    {c}

                  </option>

                ))}

          </select>

          <select

            className="input max-w-[220px]"

            value={pageSizeMode}

            onChange={(e) => {

              setPageSizeMode(e.target.value);

              setPage(1);

            }}

          >

            {PAGE_SIZE_OPTIONS.map((o) => (

              <option key={o.value} value={o.value}>

                {o.label}

              </option>

            ))}

          </select>

          <input

            className="input max-w-[120px]"

            type="number"

            placeholder="Min followers"

            value={followersMin}

            onChange={(e) => {

              setFollowersMin(e.target.value);

              setPage(1);

            }}

          />

        </div>



        <div>

          <p className="mb-2 text-sm font-medium">Join date range (stored users)</p>

          <div className="flex flex-wrap gap-4">

            <div>

              <label className="mb-1 block text-xs text-github-light">From</label>

              <input

                type="date"

                className="input"

                value={createdAfter}

                onChange={(e) => {

                  setCreatedAfter(e.target.value);

                  setPage(1);

                }}

              />

            </div>

            <div>

              <label className="mb-1 block text-xs text-github-light">To</label>

              <input

                type="date"

                className="input"

                value={createdBefore}

                onChange={(e) => {

                  setCreatedBefore(e.target.value);

                  setPage(1);

                }}

              />

            </div>

          </div>

        </div>



        <div>

          <p className="mb-2 text-sm font-medium">Sort results (server)</p>

          <div className="flex flex-wrap gap-4">

            <select

              className="input max-w-[200px]"

              value={sortBy}

              onChange={(e) => {

                setSortBy(e.target.value);

                setPage(1);

              }}

            >

              {SORT_FIELDS.map((f) => (

                <option key={f.value} value={f.value}>

                  {f.label}

                </option>

              ))}

            </select>

            <select

              className="input max-w-[240px]"

              value={sortOrder}

              onChange={(e) => {

                setSortOrder(e.target.value as "asc" | "desc");

                setPage(1);

              }}

            >

              <option value="desc">Decreasing ↓</option>

              <option value="asc">Increasing ↑</option>

            </select>

          </div>

        </div>



        <div className="flex flex-wrap gap-4">

          <select

            className="input max-w-[160px]"

            value={hasEmail}

            onChange={(e) => {

              setHasEmail(e.target.value);

              setPage(1);

            }}

          >

            <option value="">Any email</option>

            <option value="yes">Has email</option>

            <option value="no">No email</option>

          </select>

          <select

            className="input max-w-[160px]"

            value={hasBio}

            onChange={(e) => {

              setHasBio(e.target.value);

              setPage(1);

            }}

          >

            <option value="">Any description</option>

            <option value="yes">Has bio</option>

            <option value="no">No bio</option>

          </select>

        </div>

      </div>



      {loadError && (

        <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-800">{loadError}</p>

      )}



      {enrichMsg && (

        <p className="mb-4 rounded-md bg-blue-50 p-3 text-sm text-blue-900">{enrichMsg}</p>

      )}



      {country && (

        <p className="mb-4 text-sm text-amber-800">

          Country filter is active. Choose <strong>All countries (full database)</strong> to see every

          stored user.

        </p>

      )}



      <UsersDataGrid
        rowData={items}
        loading={loading}
        quickFilterText={gridQuickFilter}
        onQuickFilterChange={setGridQuickFilter}
        totalLoaded={items.length}
        totalAvailable={total}
      />



      {!showAll && total > 0 && (

        <div className="mt-4 flex flex-wrap items-center gap-2">

          <button

            className="btn-secondary"

            disabled={page <= 1 || loading}

            onClick={() => setPage((p) => p - 1)}

          >

            Load previous page

          </button>

          <span className="py-2 text-sm">

            Server page {page} of {totalPages} (grid paginates within loaded rows)

          </span>

          <button

            className="btn-secondary"

            disabled={page >= totalPages || loading}

            onClick={() => setPage((p) => p + 1)}

          >

            Load next page

          </button>

        </div>

      )}

    </div>

  );

}



export default function UsersPage() {

  return (

    <Suspense fallback={<p className="p-8">Loading users…</p>}>

      <UsersPageContent />

    </Suspense>

  );

}

