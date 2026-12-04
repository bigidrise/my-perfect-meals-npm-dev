import { createCatalogProviderFetch, CatalogProviderError } from "../services/productDiscovery/catalogProviderFetch";
import { shoppingDiscoveryOutcome } from "../services/productDiscovery/shoppingDiscoveryOutcome";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";

const url = "https://search.openfoodfacts.org/search?q=synthetic";
test("only positive catalog data is cached and it expires without caching empty results", async () => {
  let now = 0;
  const fetcher = jest.fn(async () => new Response(JSON.stringify({ hits: [{ code: "synthetic" }] })));
  const transport = createCatalogProviderFetch(fetcher, () => now);
  await transport.fetch(url); await transport.fetch(url);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(transport.stats.hits).toBe(1);
  now = 60_001;
  await transport.fetch(url);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const empty = jest.fn(async () => new Response('{"hits":[]}'));
  const noNegativeCache = createCatalogProviderFetch(empty);
  await noNegativeCache.fetch(url); await noNegativeCache.fetch(url);
  expect(empty).toHaveBeenCalledTimes(2);
});

test("concurrent requests share public data only, with independent response bodies", async () => {
  const fetcher = jest.fn(async () => new Response('{"hits":[{"code":"synthetic"}]}'));
  const transport = createCatalogProviderFetch(fetcher);
  const results = await Promise.all([transport.fetch(url), transport.fetch(url)]);
  expect(await results[0].json()).toEqual(await results[1].json());
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(transport.stats.coalesced).toBe(1);
});

test("a transient failure retries once, but 429 backs off without becoming an empty catalog", async () => {
  const fetcher = jest.fn()
    .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
    .mockResolvedValue(new Response('{"hits":[{"code":"synthetic"}]}'));
  const transport = createCatalogProviderFetch(fetcher);
  await transport.fetch(url);
  expect(fetcher).toHaveBeenCalledTimes(2);
  let now = 0;
  const limited = jest.fn(async () => new Response("limited", { status: 429, headers: { "retry-after": "10" } }));
  const backoff = createCatalogProviderFetch(limited, () => now);
  await expect(backoff.fetch(url)).rejects.toMatchObject({ kind: "rate_limited" });
  await expect(backoff.fetch(url)).rejects.toMatchObject({ kind: "rate_limited" });
  expect(limited).toHaveBeenCalledTimes(1);
  now = 10_001;
  await expect(backoff.fetch(url)).rejects.toBeInstanceOf(CatalogProviderError);
  expect(limited).toHaveBeenCalledTimes(2);
});

test("timeouts are not cached as missing products and exhausted retries retain the failure category", async () => {
  const fetcher = jest.fn(async () => { throw new DOMException("synthetic", "TimeoutError"); });
  const transport = createCatalogProviderFetch(fetcher);
  await expect(transport.fetch(url)).rejects.toMatchObject({ name: "TimeoutError" });
  expect(fetcher).toHaveBeenCalledTimes(2);
  await expect(transport.fetch(url)).rejects.toMatchObject({ name: "TimeoutError" });
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test.each([
  ["provider_timeout", { providerFailures: [{ kind: "timeout", stage: "exact" }], searched: 4 }],
  ["provider_unavailable", { providerFailures: [{ kind: "rate_limited", stage: "search" }], catalogSearchAvailable: false }],
  ["verification_failed", { providerFailures: [{ kind: "identity_mismatch", stage: "exact" }], searched: 4 }],
  ["verification_failed", { rejected: 4, searched: 4, discoveryDiagnostics: { references: 4, retrieved: 4, knownConflicts: 0 } }],
  ["profile_excluded", { rejected: 4, searched: 4, discoveryDiagnostics: { references: 4, retrieved: 4 } }],
  ["no_matches", {}],
  ["eligible", { eligible: 1 }],
  ["review_only", { reviewOnly: 1 }],
])("lookup status distinguishes %s", (expected, fields) => {
  expect(shoppingDiscoveryOutcome({ eligible: 0, reviewOnly: 0, searched: 0, rejected: 0,
    catalogSearchAvailable: true, ...fields })).toBe(expected);
});

test("USDA search and exact detail both use the configured key and require matching identity fields", async () => {
  const before = process.env.USDA_FDC_API_KEY;
  process.env.USDA_FDC_API_KEY = "synthetic-usda-key";
  const identity = { fdcId: 123, gtinUpc: "0078742230450", description: "BLACK PEPPER",
    brandName: "Synthetic Spice", marketCountry: "United States", ingredients: "Black pepper" };
  const fetcher = jest.fn(async (url: URL) => {
    if (url.hostname === "world.openfoodfacts.org") return { ok: false, status: 503 };
    expect(url.searchParams.get("api_key")).toBe("synthetic-usda-key");
    return { ok: true, status: 200, json: async () => url.pathname.endsWith("/search")
      ? { foods: [identity] } : identity };
  }) as unknown as typeof fetch;
  try {
    const provider = createUsdaBrandedAdapter(fetcher);
    const page = await provider.search({ requestedFood: "black pepper", purpose: "unknown",
      searchCategories: [{ category: "black pepper", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 8);
    const original = await provider.read(page.references[0]);
    const exact = await provider.enrich!(page.references[0], original);
    expect(exact.identityObservedAt).toBeDefined();
    expect(exact.labelReview).toBeUndefined();
    expect(exact.facts[0].completeness).toBe("unknown");
    // A conflicting brand may not refresh identity from the exact record.
    const conflicting = await provider.enrich!(page.references[0], { ...original, brand: "Different Brand" });
    expect(conflicting.identityObservedAt).toBeUndefined();
    expect(conflicting.research).toContainEqual({ source: "usda_branded", result: "identity_mismatch", phase: "detail" });
    expect(conflicting.facts).toEqual(original.facts);
  } finally {
    if (before === undefined) delete process.env.USDA_FDC_API_KEY;
    else process.env.USDA_FDC_API_KEY = before;
  }
});

test("a successful search must not offer a pepper sauce or pepper beef as the requested spice", () => {
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "Ground Black Pepper" })).toBe(true);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "Black Pepper Sauce" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "BLACK PEPPER BEEF, BLACK PEPPER" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "BLACK PEPPER CRACKERTHINS, BLACK PEPPER" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "BLACK PEPPER MARINADE, BLACK PEPPER" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "BLACK PEPPER PATE, BLACK PEPPER" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "BLACK PEPPER SALAME, BLACK PEPPER" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("black pepper", { name: "Organic Coarsely Ground Black Pepper Grinder 3 oz" })).toBe(true);
  expect(shoppingCatalogPreservesIntent("canned tuna", { name: "TUNA SALAD, TUNA" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("canned tuna", { name: "TUNA POKE, TUNA" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("canned tuna", { name: "TUNA ROLL, TUNA" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("canned tuna", { name: "CHUNK LIGHT TUNA IN WATER" })).toBe(true);
});

test("USDA's yogurt-coated snacks cannot pose as yogurt just because their short names match", async () => {
  const fetcher = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ foods: [
    { fdcId: 1, description: "GREEK YOGURT", brandName: "Synthetic Snack",
      foodCategory: "Popcorn, Peanuts, Seeds & Related Snacks", marketCountry: "United States" },
    { fdcId: 2, description: "GREEK YOGURT", brandName: "Synthetic Yogurt",
      foodCategory: "Yogurt", marketCountry: "United States" },
  ] }) })) as unknown as typeof fetch;
  const provider = createUsdaBrandedAdapter(fetcher);
  const result = await provider.search({ requestedFood: "Greek yogurt", purpose: "unknown",
    searchCategories: [{ category: "Greek yogurt", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 8);
  expect(result.references.map(ref => ref.sourceRecordId)).toEqual(["2"]);
});

describe("Refresh discovery outcomes", () => {
  const exhausted = {
    eligible: 0,
    reviewOnly: 0,
    searched: 3,
    rejected: 0,
    catalogSearchAvailable: true,
    discoveryDiagnostics: {
      references: 3,
      retrieved: 3,
      knownConflicts: 0,
      refreshExcluded: 3,
    },
  };

  test("previously displayed products are not verification failures", () => {
    expect(shoppingDiscoveryOutcome(exhausted)).toBe("no_additional_options");
  });

  test("new eligible products take precedence over refresh exclusions", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted, eligible: 1,
    })).toBe("eligible");
  });

  test("review-only products retain their review status", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted, reviewOnly: 1,
    })).toBe("review_only");
  });

  test("known profile conflicts are not hidden by refresh exclusions", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted,
      discoveryDiagnostics: {
        ...exhausted.discoveryDiagnostics, knownConflicts: 1,
      },
    })).toBe("profile_excluded");
  });

  test("partial provider failures prevent an exhausted refresh claim", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted,
      providerFailures: [{ kind: "timeout", stage: "exact" }],
    })).toBe("verification_failed");
  });

  test("complete provider timeout retains its timeout outcome", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted,
      catalogSearchAvailable: false,
      providerFailures: [{ kind: "timeout", stage: "exact" }],
      discoveryDiagnostics: {
        references: 3, retrieved: 0, refreshExcluded: 0,
      },
    })).toBe("provider_timeout");
  });

  test("unretrieved references prevent an exhausted refresh claim", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted,
      discoveryDiagnostics: {
        ...exhausted.discoveryDiagnostics, references: 4,
      },
    })).toBe("verification_failed");
  });

  test("mixed verification results prevent an exhausted refresh claim", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted,
      discoveryDiagnostics: {
        ...exhausted.discoveryDiagnostics, refreshExcluded: 2,
      },
    })).toBe("verification_failed");
  });

  test("ordinary searches cannot inherit a refresh outcome", () => {
    expect(shoppingDiscoveryOutcome({
      ...exhausted,
      discoveryDiagnostics: {
        ...exhausted.discoveryDiagnostics, refreshExcluded: 0,
      },
    })).toBe("verification_failed");
  });
});

describe("Lasagna pasta culinary relevance", () => {
  test.each([
    "NOODLE PRODUCT, EGG LASAGNA",
    "LASAGNA SEMOLINA, LASAGNA",
    "Oven Ready Lasagna",
    "No Boil Lasagna Noodles",
    "Organic Lasagne Sheets",
    "Gluten Free Lasagna Pasta",
  ])("recognizes legitimate pasta: %s", (name) => {
    expect(shoppingCatalogPreservesIntent(
      "lasagna noodles", { name }
    )).toBe(true);
  });

  test.each([
    "Frozen Beef Lasagna",
    "Three Cheese Lasagna",
    "Prepared Lasagna Dinner",
    "Lasagna Meat Sauce",
    "Chicken Lasagna",
    "Spaghetti Noodles",
  ])("rejects incorrect culinary identity: %s", (name) => {
    expect(shoppingCatalogPreservesIntent(
      "lasagna noodles", { name }
    )).toBe(false);
  });

  test("prepared meal taxonomy contradicts a pasta request", () => {
    expect(shoppingCatalogPreservesIntent(
      "lasagna noodles",
      { name: "Lasagna", category: "Prepared Meals" }
    )).toBe(false);
  });
});
