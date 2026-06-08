import { DEFAULT_API_URL } from "./api-discovery.js";
import { buildApiBaseUrls } from "./api-bases.js";
import {
  clearPreferredApiBase,
  getPreferredApiBase,
  setPreferredApiBase,
} from "./api-connection-cache.js";
import { formatConnectionError } from "./connection-error.js";

function dedupeBases(bases) {
  const out = [];
  for (const b of bases) {
    const n = String(b || "").replace(/\/$/, "");
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

async function fetchOne(base, path, fetchOpts, timeoutMs) {
  const res = await fetch(`${base}${path}`, {
    ...fetchOpts,
    cache: "no-store",
    signal: fetchOpts.signal || AbortSignal.timeout(timeoutMs),
  });
  return { res, base };
}

async function raceBases(bases, path, fetchOpts, timeoutMs) {
  const errors = [];
  let settled = 0;

  return new Promise((resolve, reject) => {
    if (!bases.length) {
      reject(new Error("No API URL configured"));
      return;
    }

    for (const base of bases) {
      fetchOne(base, path, fetchOpts, timeoutMs)
        .then((result) => resolve(result))
        .catch((err) => {
          errors.push(err);
          settled += 1;
          if (settled >= bases.length) {
            reject(errors[errors.length - 1] || new Error("Connection failed"));
          }
        });
    }
  });
}

/**
 * Call the API — LAN URL first for PCs connecting to a server on another machine.
 */
export async function apiFetch(path, options = {}, storedUrl = null) {
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const timeoutMs = options.timeoutMs ?? (isFormData ? 120000 : 20000);
  const race = !!options.raceBases;
  const { timeoutMs: _drop, raceBases: _dropRace, ...fetchOpts } = options;

  const explicit = storedUrl ? String(storedUrl).replace(/\/$/, "") : null;
  const preferred = await getPreferredApiBase();
  const bases = dedupeBases([
    ...(explicit ? [explicit] : []),
    ...(preferred && preferred !== explicit ? [preferred] : []),
    ...(await buildApiBaseUrls(storedUrl || DEFAULT_API_URL)),
  ]);

  const tryOrder = explicit ? [explicit, ...bases.filter((b) => b !== explicit)] : bases;

  // When the stored URL is stale (laptop moved networks, server IP changed),
  // sequential timeouts can add up to ~60s. For "can I reach the server?"
  // probes, race likely bases in parallel to respond quickly.
  if (race) {
    try {
      const result = await raceBases(tryOrder, path, fetchOpts, timeoutMs);
      await setPreferredApiBase(result.base);
      return result;
    } catch {
      // fall through to sequential attempts for better error messages
    }
  }

  for (const base of tryOrder) {
    try {
      const result = await fetchOne(base, path, fetchOpts, timeoutMs);
      await setPreferredApiBase(result.base);
      return result;
    } catch {
      if (base === preferred) {
        clearPreferredApiBase();
      }
    }
  }

  const hintBase =
    explicit ||
    bases.find((b) => !/localhost|127\.0\.0\.1/i.test(b)) ||
    bases[0] ||
    DEFAULT_API_URL.replace(/\/$/, "");
  throw new Error(
    formatConnectionError(new Error("Failed to fetch"), hintBase)
  );
}
