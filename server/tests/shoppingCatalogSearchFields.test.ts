import { normalizeProductEvidence } from "../services/productDiscovery/productEvidenceAdapters";
import { createOpenFoodFactsSearchAdapter } from "../services/productDiscovery/openFoodFactsSearchAdapter";

test.each(["current", "legacy"])("%s OFF search fields retain US products and exclude foreign-only products", async shape => {
  const market = (country: string) => shape === "current"
    ? { countries: [country], categories: ["en:black-peppers"] }
    : { countries_tags: [country], categories_tags: ["en:black-peppers"] };
  const fetcher = jest.fn(async () => ({
    ok: true, status: 200, json: async () => ({ hits: [
      { code: "0078742230450", product_name: "Black Pepper", brands: ["Synthetic US Brand"],
        ...market("en:united-states") },
      { code: "8902905422418", product_name: "Black Pepper", brands: ["Synthetic Foreign Brand"],
        ...market("en:india") },
    ] }),
  })) as unknown as typeof fetch;
  const provider = createOpenFoodFactsSearchAdapter(fetcher);
  const result = await provider.search({ requestedFood: "black pepper", purpose: "unknown",
    searchCategories: [{ category: "black pepper", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 25);
  expect(result.references).toEqual([{ source: "open_food_facts", sourceRecordId: "0078742230450" }]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  // Search hits remain leads; a mismatched exact record cannot become a product.
  await expect(provider.read(result.references[0])).rejects.toThrow("Catalog provider not_found");
});

test.each(["xx:member-s-mark", ""])("exact label supplies brand display without rejecting search taxonomy %s", async searchBrand => {
  const fetcher = jest.fn(async (url: URL) => ({
    ok: true, status: 200, json: async () => url.hostname === "search.openfoodfacts.org" ? { hits: [
      { code: "0078742230450", product_name: "Black Pepper", brands: searchBrand ? [searchBrand] : [],
        countries: ["en:united-states"] },
    ] } : { status: 1, product: {
      code: "0078742230450", product_name: "Black Pepper", brands: "Member's Mark",
      countries_tags: ["en:united-states"], ingredients_text: "Black pepper.",
    } },
  })) as unknown as typeof fetch;
  const provider = createOpenFoodFactsSearchAdapter(fetcher);
  const page = await provider.search({ requestedFood: "black pepper", purpose: "unknown",
    searchCategories: [{ category: "black pepper", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 25);
  const record = await provider.read(page.references[0]);
  expect(record.brand).toBe("Member's Mark");
  expect(record.facts[0].originalStatement).toBe("Black pepper.");
  const searchUrl = (fetcher as jest.Mock).mock.calls[0][0] as URL;
  expect(searchUrl.searchParams.get("q")).toContain('countries:"en:united-states"');
});

test("taxonomy decoding never excuses a contradictory brand or market", async () => {
  for (const detail of [
    { brands: "Unrelated Brand", countries_tags: ["en:united-states"] },
    { brands: "Member's Mark", countries_tags: ["en:canada"] },
  ]) {
    const fetcher = jest.fn(async (url: URL) => ({
      ok: true, status: 200, json: async () => url.hostname === "search.openfoodfacts.org" ? { hits: [
        { code: "0078742230450", product_name: "Black Pepper", brands: ["xx:member-s-mark"], countries: ["en:united-states"] },
      ] } : { status: 1, product: { code: "0078742230450", product_name: "Black Pepper", ...detail } },
    })) as unknown as typeof fetch;
    const provider = createOpenFoodFactsSearchAdapter(fetcher);
    const page = await provider.search({ requestedFood: "black pepper", purpose: "unknown",
      searchCategories: [{ category: "black pepper", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 25);
    await expect(provider.read(page.references[0])).rejects.toThrow("Catalog provider identity_mismatch");
  }
});

test.each([
  ["IN", "en:india", "India"],
  ["CA", "en:canada", "Canada"],
  ["UK", "en:united-kingdom", "United Kingdom"],
  ["AU", "en:australia", "Australia"],
  ["NZ", "en:new-zealand", "New Zealand"],
])("%s catalog search preserves regional identity and evidence", async (country, tag, market) => {
  const fetcher = jest.fn(async (url: URL) => ({
    ok: true, status: 200,
    json: async () => url.hostname === "search.openfoodfacts.org"
      ? { hits: [
          { code: "8902905422418", product_name: "Black Pepper",
            brands: ["Synthetic Regional Brand"], countries: [tag] },
          { code: "0078742230450", product_name: "Black Pepper",
            brands: ["Synthetic US Brand"], countries: ["en:united-states"] },
        ] }
      : { status: 1, product: {
          code: "8902905422418", product_name: "Black Pepper",
          brands: "Synthetic Regional Brand",
          countries_tags: [tag], ingredients_text: "Black pepper.",
        } },
  })) as unknown as typeof fetch;

  const provider = createOpenFoodFactsSearchAdapter(fetcher, 1, 25, country);
  const page = await provider.search({
    requestedFood: "black pepper", purpose: "unknown",
    searchCategories: [{
      category: "black pepper", preservesPurpose: true,
      adaptationReasonRequirementIds: [],
    }],
  }, null, 25);

  expect(page.references).toEqual([
    { source: "open_food_facts", sourceRecordId: "8902905422418" },
  ]);
  const record = await provider.read(page.references[0]);
  expect(record.market).toBe(market);
  expect(record.facts.length).toBeGreaterThan(0);
  const normalized = normalizeProductEvidence(record);
  expect(normalized.identity.provenance.market).toBe(market);
  expect(normalized.facts.length).toBeGreaterThan(0);
  expect(normalized.facts.every(fact => fact.provenance.market === market)).toBe(true);

  const url = (fetcher as jest.Mock).mock.calls[0][0] as URL;
  expect(url.searchParams.get("q")).toContain(`countries:"${tag}"`);
});

test("unsupported explicit markets cannot silently use the US catalog", () => {
  expect(() => createOpenFoodFactsSearchAdapter(
    jest.fn() as unknown as typeof fetch, 1, 25, "XX",
  )).toThrow("Unsupported product catalog market.");
});
