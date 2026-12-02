/**
 * Public catalog transport only. Never caches users, requirements or verdicts.
 * Successful source responses are short-lived; failures are never cached as
 * empty catalogs. Bounds protect upstream APIs and avoid retry storms.
 */
type Cached = { body: string; headers: [string, string][]; expires: number };
export type CatalogFailureKind = "timeout" | "rate_limited" | "unavailable" | "invalid_response" | "identity_mismatch" | "not_found";
export class CatalogProviderError extends Error {
  constructor(public readonly kind: CatalogFailureKind, public readonly status?: number) {
    super(`Catalog provider ${kind}`);
    this.name = "CatalogProviderError";
  }
}
export function catalogFailureKind(error: unknown): CatalogFailureKind {
  if (error instanceof CatalogProviderError) return error.kind;
  return error instanceof Error && /timeout|abort/i.test(error.name) ? "timeout" : "unavailable";
}

export function createCatalogProviderFetch(
  fetcher: typeof fetch = fetch, now = Date.now,
) {
  const cache = new Map<string, Cached>();
  const pending = new Map<string, Promise<Cached>>();
  const cooldown = new Map<string, number>();
  const stats = { hits: 0, misses: 0, coalesced: 0, retries: 0, rateLimited: 0 };
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    // Credential-bearing URLs remain internal keys, never diagnostic output.
    if (!["search.openfoodfacts.org", "world.openfoodfacts.org", "api.nal.usda.gov"].includes(url.hostname) ||
        init?.method && init.method !== "GET") return fetcher(input, init);
    const key = url.toString();
    const saved = cache.get(key);
    const response = (entry: Cached) => new Response(entry.body, { status: 200, headers: entry.headers });
    if (saved && saved.expires > now()) { stats.hits++; return response(saved); }
    if (pending.has(key)) { stats.coalesced++; return response(await pending.get(key)!); }
    if ((cooldown.get(url.hostname) ?? 0) > now()) throw new CatalogProviderError("rate_limited", 429);
    stats.misses++;
    const operation = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          // Each attempt owns a fresh bounded signal; a spent timeout signal
          // must not make the second attempt fail before it reaches the source.
          const timeout = url.hostname === "world.openfoodfacts.org" ? 6000 : 8000;
          const result = await fetcher(input, { ...init, signal: AbortSignal.timeout(timeout) });
          if (result.status === 429) {
            stats.rateLimited++;
            const seconds = Number(result.headers.get("retry-after"));
            cooldown.set(url.hostname, now() + Math.min(60, Math.max(5, seconds || 15)) * 1000);
            throw new CatalogProviderError("rate_limited", 429);
          }
          if (!result.ok) throw new CatalogProviderError("unavailable", result.status);
          const body = await result.text();
          let payload;
          try { payload = JSON.parse(body); } catch { throw new CatalogProviderError("invalid_response"); }
          const entry = { body, headers: [...result.headers.entries()],
            expires: now() + (url.hostname === "search.openfoodfacts.org" ? 60_000 : 120_000) };
          const positive = Array.isArray(payload.hits) ? payload.hits.length > 0
            : Array.isArray(payload.foods) ? payload.foods.length > 0
            : payload.status === 1 && !!payload.product;
          if (positive) { cache.delete(key); cache.set(key, entry); }
          while (cache.size > 256) cache.delete(cache.keys().next().value!);
          return entry;
        } catch (error) {
          const kind = catalogFailureKind(error);
          const retryable = kind === "timeout" || kind === "unavailable" &&
            (!(error instanceof CatalogProviderError) || !error.status || [502, 503, 504].includes(error.status));
          if (attempt || !retryable) throw error;
          stats.retries++;
          await new Promise(resolve => setTimeout(resolve, 150));
        }
      }
      throw new CatalogProviderError("unavailable");
    })();
    pending.set(key, operation);
    try { return response(await operation); }
    finally { pending.delete(key); }
  };
  return { fetch: request, stats };
}
export const catalogProviderTransport = createCatalogProviderFetch();
export const catalogProviderFetch = catalogProviderTransport.fetch;
